param(
  [int]$Port = 8080
)

$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$ProjectRoot = Split-Path -Parent $Root
$EnvFile = Join-Path $ProjectRoot ".env"
$DataFile = Join-Path $Root "data\requests.json"
$AiKeysFile = Join-Path $Root "data\ai-keys.json"
$UsersFile = Join-Path $Root "data\users.json"

function Load-EnvFile($Path) {
  if (-not (Test-Path $Path)) { return }
  Get-Content -Path $Path -Encoding utf8 | ForEach-Object {
    $line = $_.Trim()
    if ([string]::IsNullOrWhiteSpace($line) -or $line.StartsWith("#")) { return }
    $idx = $line.IndexOf("=")
    if ($idx -gt 0) {
      $k = $line.Substring(0, $idx).Trim()
      $v = $line.Substring($idx + 1).Trim().Trim('"').Trim("'")
      if (-not [string]::IsNullOrWhiteSpace($k)) {
        [Environment]::SetEnvironmentVariable($k, $v, "Process")
      }
    }
  }
}
Load-EnvFile $EnvFile

if (-not (Test-Path $DataFile)) {
  "[]" | Out-File -FilePath $DataFile -Encoding utf8
}
if (-not (Test-Path $AiKeysFile)) {
  "[]" | Out-File -FilePath $AiKeysFile -Encoding utf8
}
if (-not (Test-Path $UsersFile)) {
  "[]" | Out-File -FilePath $UsersFile -Encoding utf8
}

$Sessions = @{}
$script:NeonReady = $false

$MimeTypes = @{
  ".html" = "text/html; charset=utf-8"
  ".css"  = "text/css; charset=utf-8"
  ".js"   = "application/javascript; charset=utf-8"
  ".json" = "application/json; charset=utf-8"
  ".svg"  = "image/svg+xml"
  ".png"  = "image/png"
  ".jpg"  = "image/jpeg"
  ".jpeg" = "image/jpeg"
  ".ico"  = "image/x-icon"
}

$Listener = New-Object System.Net.HttpListener
$Prefix = "http://localhost:$Port/"
$Listener.Prefixes.Add($Prefix)
$Listener.Start()

Write-Host "====================================================" -ForegroundColor Cyan
Write-Host " NEXORA Creative Hub running at $Prefix" -ForegroundColor Green
Write-Host " Press Ctrl+C to stop the server." -ForegroundColor Yellow
Write-Host "====================================================" -ForegroundColor Cyan

function Send-Json($Response, $StatusCode, $Obj) {
  $json = $Obj | ConvertTo-Json -Depth 8
  if ($Obj -is [System.Array] -and $Obj.Count -eq 1) {
    $json = "[$json]"
  } elseif ($Obj -is [System.Array] -and $Obj.Count -eq 0) {
    $json = "[]"
  }
  $bytes = [System.Text.Encoding]::UTF8.GetBytes($json)
  $Response.StatusCode = $StatusCode
  $Response.ContentType = "application/json; charset=utf-8"
  $Response.ContentLength64 = $bytes.Length
  $Response.OutputStream.Write($bytes, 0, $bytes.Length)
  $Response.Close()
}

function Escape-Xml($s) {
  if ([string]::IsNullOrEmpty($s)) { return "" }
  return $s.Replace("&","&amp;").Replace("<","&lt;").Replace(">","&gt;").Replace('"',"&quot;").Replace("'","&apos;")
}

function Mask-ApiKey($k) {
  if ([string]::IsNullOrWhiteSpace($k)) { return "" }
  $s = [string]$k
  if ($s.Length -le 8) { return "••••••••" }
  return $s.Substring(0, 4) + "••••••••" + $s.Substring($s.Length - 4)
}

function Get-PasswordHash($PlainPassword) {
  $sha = [System.Security.Cryptography.SHA256]::Create()
  $bytes = [System.Text.Encoding]::UTF8.GetBytes("NEXORA_SALT_2026:$PlainPassword")
  return ($sha.ComputeHash($bytes) | ForEach-Object { $_.ToString("x2") }) -join ""
}

function Get-SessionUser($Request) {
  $auth = $Request.Headers["Authorization"]
  if ([string]::IsNullOrWhiteSpace($auth) -or -not $auth.StartsWith("Bearer ")) {
    return $null
  }
  $token = $auth.Substring(7).Trim()
  if ($Sessions.ContainsKey($token)) {
    return $Sessions[$token]
  }
  return $null
}

function Require-Manager($Request, $Response) {
  $u = Get-SessionUser $Request
  if ($null -eq $u -or $u.role -ne "manager") {
    Send-Json $Response 403 @{ ok = $false; error = "Forbidden: Manager permissions required" }
    return $false
  }
  return $true
}

function Read-JsonArray($FilePath) {
  $raw = Get-Content -Path $FilePath -Raw -Encoding utf8
  if ([string]::IsNullOrWhiteSpace($raw)) { return ,@() }
  $parsed = $raw | ConvertFrom-Json
  if ($null -eq $parsed) { return ,@() }
  if ($parsed -is [System.Array]) { return ,$parsed }
  return ,@($parsed)
}

function Get-NeonConnString {
  if (-not [string]::IsNullOrWhiteSpace($env:NEON_DATABASE_URL)) { return $env:NEON_DATABASE_URL.Trim() }
  if (-not [string]::IsNullOrWhiteSpace($env:DATABASE_URL)) { return $env:DATABASE_URL.Trim() }
  return ""
}

function Get-NeonHost($ConnStr) {
  if ([string]::IsNullOrWhiteSpace($ConnStr)) { return "" }
  try {
    $uri = [System.Uri]$ConnStr
    return $uri.Host
  } catch {
    if ($ConnStr -match "@([^/:?]+)") { return $Matches[1] }
    return ""
  }
}

function Invoke-NeonSql($Query, $Params = @(), $ConnOverride = "") {
  $conn = if (-not [string]::IsNullOrWhiteSpace($ConnOverride)) { $ConnOverride } else { Get-NeonConnString }
  if ([string]::IsNullOrWhiteSpace($conn)) { throw "Neon connection string is not configured." }
  $hostName = Get-NeonHost $conn
  if ([string]::IsNullOrWhiteSpace($hostName)) { throw "Invalid Neon PostgreSQL connection string." }

  $endpoint = "https://$hostName/sql"
  $bodyObj = @{ query = $Query; params = @($Params) }
  $jsonBody = $bodyObj | ConvertTo-Json -Depth 10 -Compress
  $headers = @{
    "Neon-Connection-String" = $conn
    "Accept"                 = "application/json"
  }
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  $wc = New-Object System.Net.WebClient
  $wc.Encoding = [System.Text.Encoding]::UTF8
  $wc.Headers.Add("Content-Type", "application/json; charset=utf-8")
  $wc.Headers.Add("Accept", "application/json")
  $wc.Headers.Add("Neon-Connection-String", $conn)
  $rawResp = $wc.UploadString($endpoint, "POST", $jsonBody)
  return ($rawResp | ConvertFrom-Json)
}

function Initialize-NeonDatabase($ConnOverride = "") {
  $conn = if (-not [string]::IsNullOrWhiteSpace($ConnOverride)) { $ConnOverride } else { Get-NeonConnString }
  if ([string]::IsNullOrWhiteSpace($conn)) {
    $script:NeonReady = $false
    return $false
  }

  Invoke-NeonSql "CREATE TABLE IF NOT EXISTS nx_requests (id TEXT PRIMARY KEY, name TEXT NOT NULL DEFAULT '', email TEXT NOT NULL DEFAULT '', phone TEXT NOT NULL DEFAULT '', service TEXT NOT NULL DEFAULT '', business TEXT NOT NULL DEFAULT '', budget TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'تم الاستلام', created_at TEXT NOT NULL);" @() $conn | Out-Null
  Invoke-NeonSql "CREATE TABLE IF NOT EXISTS nx_users (id TEXT PRIMARY KEY, name_ar TEXT NOT NULL, name_en TEXT NOT NULL, email TEXT UNIQUE NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'client', created_at TEXT NOT NULL);" @() $conn | Out-Null
  Invoke-NeonSql "CREATE TABLE IF NOT EXISTS nx_ai_roles (role_id TEXT PRIMARY KEY, sort_order INTEGER NOT NULL, title_ar TEXT NOT NULL, title_en TEXT NOT NULL, scope_ar TEXT NOT NULL, scope_en TEXT NOT NULL, provider_options JSONB NOT NULL DEFAULT '[]'::jsonb, alternatives JSONB NOT NULL DEFAULT '[]'::jsonb, updated_at TEXT NOT NULL DEFAULT '');" @() $conn | Out-Null

  # Seed Users if empty
  $uCount = [int](Invoke-NeonSql "SELECT COUNT(*)::int AS cnt FROM nx_users;" @() $conn).rows[0].cnt
  if ($uCount -eq 0) {
    foreach ($u in (Read-JsonArray $UsersFile)) {
      Invoke-NeonSql "INSERT INTO nx_users (id, name_ar, name_en, email, password_hash, role, created_at) VALUES (`$1, `$2, `$3, `$4, `$5, `$6, `$7) ON CONFLICT (id) DO NOTHING;" @([string]$u.id, [string]$u.nameAr, [string]$u.nameEn, [string]$u.email, [string]$u.passwordHash, [string]$u.role, [string]$u.createdAt) $conn | Out-Null
    }
  }

  # Seed Requests if empty
  $rCount = [int](Invoke-NeonSql "SELECT COUNT(*)::int AS cnt FROM nx_requests;" @() $conn).rows[0].cnt
  if ($rCount -eq 0) {
    foreach ($r in (Read-JsonArray $DataFile)) {
      Invoke-NeonSql "INSERT INTO nx_requests (id, name, email, phone, service, business, budget, notes, status, created_at) VALUES (`$1, `$2, `$3, `$4, `$5, `$6, `$7, `$8, `$9, `$10) ON CONFLICT (id) DO NOTHING;" @([string]$r.id, [string]$r.name, [string]$r.email, [string]$r.phone, [string]$r.service, [string]$r.business, [string]$r.budget, [string]$r.notes, [string]$r.status, [string]$r.createdAt) $conn | Out-Null
    }
  }

  # Seed AI Roles if empty
  $aCount = [int](Invoke-NeonSql "SELECT COUNT(*)::int AS cnt FROM nx_ai_roles;" @() $conn).rows[0].cnt
  if ($aCount -eq 0) {
    foreach ($role in (Read-JsonArray $AiKeysFile)) {
      $provJson = ($role.providerOptions | ConvertTo-Json -Depth 5 -Compress)
      if (-not $provJson.StartsWith("[")) { $provJson = "[$provJson]" }
      $altJson = ($role.alternatives | ConvertTo-Json -Depth 6 -Compress)
      if (-not $altJson.StartsWith("[")) { $altJson = "[$altJson]" }
      Invoke-NeonSql "INSERT INTO nx_ai_roles (role_id, sort_order, title_ar, title_en, scope_ar, scope_en, provider_options, alternatives, updated_at) VALUES (`$1, `$2, `$3, `$4, `$5, `$6, `$7::jsonb, `$8::jsonb, `$9) ON CONFLICT (role_id) DO NOTHING;" @([string]$role.roleId, [int]$role.order, [string]$role.titleAr, [string]$role.titleEn, [string]$role.scopeAr, [string]$role.scopeEn, $provJson, $altJson, [string]$role.updatedAt) $conn | Out-Null
    }
  }

  $script:NeonReady = $true
  return $true
}

if (-not [string]::IsNullOrWhiteSpace((Get-NeonConnString))) {
  try {
    Initialize-NeonDatabase | Out-Null
    Write-Host " Connected to Neon Postgres: $(Get-NeonHost (Get-NeonConnString))" -ForegroundColor Cyan
  } catch {
    Write-Host " Neon connection warning (falling back to local JSON): $($_.Exception.Message)" -ForegroundColor Yellow
    $script:NeonReady = $false
  }
}

function Db-GetUsers {
  if ($script:NeonReady) {
    $res = Invoke-NeonSql "SELECT id, name_ar AS ""nameAr"", name_en AS ""nameEn"", email, password_hash AS ""passwordHash"", role, created_at AS ""createdAt"" FROM nx_users;"
    return ,@($res.rows)
  }
  return ,(Read-JsonArray $UsersFile)
}

function Db-InsertUser($NewUser) {
  if ($script:NeonReady) {
    Invoke-NeonSql "INSERT INTO nx_users (id, name_ar, name_en, email, password_hash, role, created_at) VALUES (`$1, `$2, `$3, `$4, `$5, `$6, `$7);" @([string]$NewUser.id, [string]$NewUser.nameAr, [string]$NewUser.nameEn, [string]$NewUser.email, [string]$NewUser.passwordHash, [string]$NewUser.role, [string]$NewUser.createdAt) | Out-Null
    return
  }
  $users = Read-JsonArray $UsersFile
  $updated = @($users) + @($NewUser)
  $updated | ConvertTo-Json -Depth 5 | Out-File -FilePath $UsersFile -Encoding utf8
}

function Db-GetRequests {
  if ($script:NeonReady) {
    $res = Invoke-NeonSql "SELECT id, name, email, phone, service, business, budget, notes, status, created_at AS ""createdAt"" FROM nx_requests ORDER BY created_at DESC;"
    return ,@($res.rows)
  }
  return ,(Read-JsonArray $DataFile)
}

function Db-InsertRequest($Entry) {
  if ($script:NeonReady) {
    Invoke-NeonSql "INSERT INTO nx_requests (id, name, email, phone, service, business, budget, notes, status, created_at) VALUES (`$1, `$2, `$3, `$4, `$5, `$6, `$7, `$8, `$9, `$10);" @([string]$Entry.id, [string]$Entry.name, [string]$Entry.email, [string]$Entry.phone, [string]$Entry.service, [string]$Entry.business, [string]$Entry.budget, [string]$Entry.notes, [string]$Entry.status, [string]$Entry.createdAt) | Out-Null
    return
  }
  $list = Read-JsonArray $DataFile
  $updated = @($Entry) + $list
  $updated | ConvertTo-Json -Depth 6 | Out-File -FilePath $DataFile -Encoding utf8
}

function Db-UpdateRequestStatus($Id, $Status) {
  if ($script:NeonReady) {
    Invoke-NeonSql "UPDATE nx_requests SET status = `$1 WHERE id = `$2;" @([string]$Status, [string]$Id) | Out-Null
    return
  }
  $list = Read-JsonArray $DataFile
  foreach ($item in $list) {
    if ($item.id -eq $Id) { $item.status = $Status }
  }
  $list | ConvertTo-Json -Depth 6 | Out-File -FilePath $DataFile -Encoding utf8
}

function Db-GetAiRoles {
  if ($script:NeonReady) {
    $res = Invoke-NeonSql "SELECT role_id AS ""roleId"", sort_order AS ""order"", title_ar AS ""titleAr"", title_en AS ""titleEn"", scope_ar AS ""scopeAr"", scope_en AS ""scopeEn"", provider_options AS ""providerOptions"", alternatives, updated_at AS ""updatedAt"" FROM nx_ai_roles ORDER BY sort_order ASC;"
    return ,@($res.rows)
  }
  return ,(Read-JsonArray $AiKeysFile)
}

function Db-SaveAiRoles($Roles, $TargetRoleId = "", $UpdatedAlts = $null, $UpdatedAt = "") {
  if ($script:NeonReady -and -not [string]::IsNullOrWhiteSpace($TargetRoleId)) {
    $altJson = ($UpdatedAlts | ConvertTo-Json -Depth 6 -Compress)
    if (-not $altJson.StartsWith("[")) { $altJson = "[$altJson]" }
    Invoke-NeonSql "UPDATE nx_ai_roles SET alternatives = `$1::jsonb, updated_at = `$2 WHERE role_id = `$3;" @($altJson, [string]$UpdatedAt, [string]$TargetRoleId) | Out-Null
    return
  }
  $Roles | ConvertTo-Json -Depth 8 | Out-File -FilePath $AiKeysFile -Encoding utf8
}

function Get-ActiveGeminiKey {
  if (-not [string]::IsNullOrWhiteSpace($env:GEMINI_API_KEY)) {
    return $env:GEMINI_API_KEY
  }
  try {
    $roles = Db-GetAiRoles
    foreach ($r in $roles) {
      foreach ($alt in $r.alternatives) {
        if ($alt.enabled -and -not [string]::IsNullOrWhiteSpace($alt.apiKey) -and ($alt.provider -match "Gemini")) {
          return [string]$alt.apiKey
        }
      }
    }
  } catch {}
  return ""
}

function Build-CreativeSvg($Title, $Headline, $Subtitle, $Version, $AccentNote) {
  $t = Escape-Xml $Title
  $h = Escape-Xml $Headline
  $sub = Escape-Xml $Subtitle
  $ver = Escape-Xml $Version
  $note = Escape-Xml $AccentNote
  if ($h.Length -gt 54) { $h = $h.Substring(0, 51) + "..." }
  if ($sub.Length -gt 64) { $sub = $sub.Substring(0, 61) + "..." }
  return @"
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 450" width="800" height="450">
  <defs>
    <linearGradient id="bgGrad" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#240046"/>
      <stop offset="65%" stop-color="#480C80"/>
      <stop offset="100%" stop-color="#7410C8"/>
    </linearGradient>
    <linearGradient id="goldGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#FFD21C"/>
      <stop offset="100%" stop-color="#F59E0B"/>
    </linearGradient>
  </defs>
  <rect width="800" height="450" rx="24" fill="url(#bgGrad)"/>
  <circle cx="710" cy="80" r="140" fill="#7410C8" opacity="0.35"/>
  <circle cx="90" cy="390" r="120" fill="#FFD21C" opacity="0.12"/>
  <rect x="44" y="38" width="210" height="36" rx="18" fill="rgba(255,255,255,0.12)" stroke="#FFD21C" stroke-width="1"/>
  <text x="149" y="61" font-family="Cairo, Manrope, sans-serif" font-size="14" font-weight="700" fill="#FFD21C" text-anchor="middle">NEXORA AI • $ver</text>
  <text x="750" y="61" font-family="Manrope, sans-serif" font-size="14" font-weight="700" fill="rgba(255,255,255,0.75)" text-anchor="end">$t</text>
  <rect x="44" y="106" width="712" height="220" rx="18" fill="rgba(255,255,255,0.07)" stroke="rgba(255,255,255,0.18)"/>
  <text x="400" y="188" font-family="Cairo, Manrope, sans-serif" font-size="30" font-weight="800" fill="#FFFFFF" text-anchor="middle">$h</text>
  <text x="400" y="236" font-family="Cairo, Manrope, sans-serif" font-size="18" font-weight="600" fill="rgba(255,255,255,0.85)" text-anchor="middle">$sub</text>
  <rect x="290" y="264" width="220" height="40" rx="20" fill="url(#goldGrad)"/>
  <text x="400" y="290" font-family="Cairo, Manrope, sans-serif" font-size="15" font-weight="800" fill="#240046" text-anchor="middle">Dream Bigger. Grow Smarter.</text>
  <text x="400" y="388" font-family="Cairo, Manrope, sans-serif" font-size="14" font-weight="600" fill="rgba(255,255,255,0.72)" text-anchor="middle">$note</text>
</svg>
"@
}

function Invoke-NexoraAIStage($Payload) {
  $secId = [string]$Payload.sectorId
  $stageIdx = [int]$Payload.stageIdx
  $lang = if ($Payload.lang -eq "en") { "en" } else { "ar" }
  $inp = $Payload.inputs
  $all = $Payload.allStageInputs

  $s0 = if ($all -and $all.'0') { $all.'0' } else { $inp }
  $s1 = if ($all -and $all.'1') { $all.'1' } else { $inp }

  $sectorMeta = @{
    "individual-services" = @{ ar="الخدمات الفردية"; en="Individual Services"; durAr="2–4 أيام عمل"; durEn="2–4 business days"; fmtAr="PNG + SVG + PDF + MP4"; fmtEn="PNG + SVG + PDF + MP4"; nextAr="باقة STARTER الشهرية أو باقة Brand Starter"; nextEn="STARTER Social Retainer or Brand Starter" }
    "branding"            = @{ ar="الهوية والعلامات التجارية"; en="Branding & Visual Identity"; durAr="5–20 يوم عمل"; durEn="5–20 business days"; fmtAr="SVG + AI + PDF + دليل الهوية"; fmtEn="SVG + AI + PDF + Brand Book"; nextAr="موقع تعريفي أو باقة سوشيال ميديا"; nextEn="Corporate Website or Social Retainer" }
    "graphic-design"      = @{ ar="التصميم الجرافيكي والإعلانات"; en="Graphic & Ad Design"; durAr="2–4 أيام عمل"; durEn="2–4 business days"; fmtAr="PNG + JPG + PDF للطباعة"; fmtEn="PNG + JPG + Print-ready PDF"; nextAr="اشتراك سوشيال ميديا شهري"; nextEn="Monthly Social Media Retainer" }
    "social-media"        = @{ ar="إدارة السوشيال ميديا"; en="Social Media Management"; durAr="دورة شهرية متجددة"; durEn="Monthly recurring cycle"; fmtAr="خطة محتوى + منشورات + Reels + تقرير KPI"; fmtEn="Content Calendar + Posts + Reels + KPI PDF"; nextAr="حملات إعلانية ممولة لتسريع الوصول"; nextEn="Paid Ads Management to amplify reach" }
    "paid-ads"            = @{ ar="التسويق والإعلانات الممولة"; en="Paid Advertising & Performance"; durAr="3–5 أيام إعداد + إدارة شهرية"; durEn="3–5d setup + monthly"; fmtAr="خطة حملة + Pixel + تقرير إنفاق ونتائج"; fmtEn="Campaign Plan + Pixel + ROI Report"; nextAr="تحسين صفحة الهبوط لرفع التحويل"; nextEn="Landing Page CRO optimization" }
    "websites"            = @{ ar="المواقع والمتاجر الإلكترونية"; en="Websites & E-Commerce"; durAr="7–40 يوم عمل"; durEn="7–40 business days"; fmtAr="موقع متجاوب + لوحة تحكم + تدريب"; fmtEn="Responsive Site + CMS + Training"; nextAr="حملات SEO وإعلانات لجلب الزيارات"; nextEn="SEO & Paid Ads for traffic" }
    "startups"            = @{ ar="تأسيس المشروعات الناشئة"; en="Startup Launch Solutions"; durAr="14–30 يوم عمل"; durEn="14–30 business days"; fmtAr="هوية + موقع/هبوط + سوشيال + ملف تعريفي"; fmtEn="Identity + Web + Social + Profile"; nextAr="خطة نمو الـ 90 يومًا واشتراك شهري"; nextEn="90-Day Growth Plan & Retainer" }
    "video-content"       = @{ ar="المحتوى والتصوير والفيديو"; en="Video, Reels & Content"; durAr="2–7 أيام عمل"; durEn="2–7 business days"; fmtAr="MP4 (9:16 / 16:9) + Captions"; fmtEn="MP4 (9:16 / 16:9) + Captions"; nextAr="باقة إدارة سوشيال شاملة للـ Reels"; nextEn="GROWTH Social Package with Reels" }
    "consulting"          = @{ ar="الاستشارات والحلول الرقمية"; en="Digital & Brand Consulting"; durAr="3–7 أيام عمل"; durEn="3–7 business days"; fmtAr="جلسة تشخيص + تقرير PDF + خارطة طريق"; fmtEn="Diagnostic Call + Audit PDF + Roadmap"; nextAr="بدء تنفيذ التوصيات عبر باقة مناسبة"; nextEn="Execute roadmap via tailored package" }
    "feasibility-studies" = @{ ar="دراسات الجدوى الشاملة"; en="Comprehensive Feasibility Studies"; durAr="7–25 يوم عمل"; durEn="7–25 business days"; fmtAr="تقرير PDF + نموذج مالي Excel + دليل الموردين والتسعير"; fmtEn="Feasibility PDF + Excel Model + Sourcing & Pricing Matrix"; nextAr="باقة START SMART أو LAUNCH PRO لتنفيذ المشروع"; nextEn="START SMART or LAUNCH PRO launch bundle" }
  }
  $meta = if ($sectorMeta.ContainsKey($secId)) { $sectorMeta[$secId] } else { $sectorMeta["individual-services"] }
  $secTitle = if ($lang -eq "ar") { $meta.ar } else { $meta.en }
  $dur = if ($lang -eq "ar") { $meta.durAr } else { $meta.durEn }
  $fmts = if ($lang -eq "ar") { $meta.fmtAr } else { $meta.fmtEn }
  $nextRec = if ($lang -eq "ar") { $meta.nextAr } else { $meta.nextEn }

  $chosenSvc = if ($s0.selectedService) { [string]$s0.selectedService }
               elseif ($s1.projectSectorType) { [string]$s1.projectSectorType }
               elseif ($s1.brandName) { [string]$s1.brandName }
               elseif ($s1.ventureName) { [string]$s1.ventureName }
               elseif ($s1.siteType) { [string]$s1.siteType }
               elseif ($s1.adGoal) { [string]$s1.adGoal }
               elseif ($s1.channels) { [string]$s1.channels }
               elseif ($s1.videoFormat) { [string]$s1.videoFormat }
               elseif ($s1.challengeType) { [string]$s1.challengeType }
               elseif ($s1.assetType) { [string]$s1.assetType }
               else { $secTitle }

  $copyBase = if ($s1.copyDetails) { [string]$s1.copyDetails }
              elseif ($s1.procurementNeeds) { [string]$s1.procurementNeeds }
              elseif ($s1.copyText) { [string]$s1.copyText }
              elseif ($s1.audience) { [string]$s1.audience }
              elseif ($s1.sitemapNotes) { [string]$s1.sitemapNotes }
              elseif ($s1.targetMarket) { [string]$s1.targetMarket }
              elseif ($s1.scriptIdea) { [string]$s1.scriptIdea }
              elseif ($s1.bottleneck) { [string]$s1.bottleneck }
              elseif ($s1.voiceNotes) { [string]$s1.voiceNotes }
              elseif ($s0.projectGoal) { [string]$s0.projectGoal }
              else { $secTitle }

  $dims = if ($s1.dimensions) { [string]$s1.dimensions }
          elseif ($s1.city) { [string]$s1.city + " | " + [string]$s1.capitalBudget }
          elseif ($s1.monthlySpend) { [string]$s1.monthlySpend + " | " + [string]$s1.geoTarget }
          elseif ($s1.languages) { [string]$s1.languages + " | " + [string]$s1.domainStatus }
          elseif ($s1.duration) { [string]$s1.duration }
          elseif ($s1.brandTone) { [string]$s1.brandTone }
          elseif ($s1.ventureStage) { [string]$s1.ventureStage }
          elseif ($s1.channels) { [string]$s1.channels }
          else { $dur }

  $svgOutput = ""
  if ($stageIdx -eq 3) {
    $svgOutput = Build-CreativeSvg "$secTitle • $chosenSvc" $copyBase $dims "v1.0" $(if ($lang -eq "ar") { "نسخة معاينة أولية مولّدة بالذكاء الاصطناعي — جاهزة للمراجعة" } else { "AI-Generated Initial Preview — Ready for Review" })
  } elseif ($stageIdx -eq 4) {
    $revVer = if ($inp.versionReviewed) { [string]$inp.versionReviewed + " → v1.1" } else { "v1.1" }
    $revNote = if ($inp.consolidatedNotes) { [string]$inp.consolidatedNotes } else { $dims }
    $svgOutput = Build-CreativeSvg "$secTitle • $chosenSvc" $copyBase $revNote $revVer $(if ($lang -eq "ar") { "نسخة معدّلة وفق ملاحظات العميل المجمعة" } else { "Updated per Consolidated Client Feedback" })
  }

  $apiKey = Get-ActiveGeminiKey
  if (-not [string]::IsNullOrWhiteSpace($apiKey)) {
    try {
      $inpJson = $inp | ConvertTo-Json -Depth 5 -Compress
      $langLabel = if ($lang -eq "ar") { "Arabic" } else { "English" }
      $promptText = @"
You are the NEXORA Creative Hub AI Operations Team executing stage index $stageIdx (0-5) for sector '$secId' ($secTitle — '$chosenSvc').
Respond ONLY in valid JSON with keys:
- agentName (string, role title in $langLabel)
- summary (string, concise 2-3 sentence action summary in $langLabel)
- insights (array of 3 short actionable bullet strings in $langLabel)
- qaChecklist (array of 3 short QA verification strings in $langLabel)
- copySuggestions (array of 3 marketing/strategy copy variants if stageIdx is 1, else empty array)
- nextStep (string, clear next action in $langLabel)
Client inputs: $inpJson
"@
      $reqBody = @{
        contents = @(@{ parts = @(@{ text = $promptText }) })
        generationConfig = @{ responseMimeType = "application/json" }
      } | ConvertTo-Json -Depth 6

      $uri = "https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=$apiKey"
      $resp = Invoke-RestMethod -Uri $uri -Method Post -ContentType "application/json; charset=utf-8" -Body ([System.Text.Encoding]::UTF8.GetBytes($reqBody)) -TimeoutSec 20
      $rawText = $resp.candidates[0].content.parts[0].text
      $aiJson = $rawText | ConvertFrom-Json
      return [PSCustomObject]@{
        mode            = "gemini"
        model           = "gemini-2.5-flash"
        agentName       = $aiJson.agentName
        summary         = $aiJson.summary
        insights        = @($aiJson.insights)
        qaChecklist     = @($aiJson.qaChecklist)
        copySuggestions = @($aiJson.copySuggestions)
        deliverableSvg  = $svgOutput
        nextStep        = $aiJson.nextStep
      }
    } catch {}
  }

  $shortCopy = if ($copyBase.Length -gt 65) { $copyBase.Substring(0, 62) + "..." } else { $copyBase }
  if ($lang -eq "ar") {
    switch ($stageIdx) {
      0 {
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "وكيل تأهيل الطلبات الذكي — قطاع $secTitle"
          summary = "تم تحليل طلبك في قطاع «$secTitle» وتأكيد توافق الاحتياج مع خطة التنفيذ القياسية بمدة استرشادية ($dur)."
          insights = @("القطاع / المسار: $secTitle ($chosenSvc)", "صيغ التسليم المعتمدة: $fmts", "إدارة التنفيذ عبر نقطة تواصل واحدة ومراجعة جودة داخلية")
          qaChecklist = @("تأكيد بيانات العميل", "مطابقة الطلب لنطاق القطاع", "تحديد الأولوية الزمنية")
          copySuggestions = @(); deliverableSvg = ""
          nextStep = "انتقل إلى المرحلة 02 لاستكمال متطلبات التخطيط والبيانات التفصيلية."
        }
      }
      1 {
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "محلل المتطلبات والاستراتيجية الذكي — قطاع $secTitle"
          summary = "تم فحص مدخلاتك التفصيلية («$dims») لقطاع «$secTitle». البيانات مكتملة وجاهزة للتنفيذ، وإليك 3 مقترحات مخصصة:"
          insights = @("المحددات المعتمدة: $dims", "مواءمة الرسالة الأساسية مع الجمهور المستهدف للقطاع", "توصية NEXORA: الحفاظ على تباين بصري عالٍ ووضوح العرض الأساسي")
          qaChecklist = @("اكتمال البيانات الأساسية", "وضوح الجمهور والهدف", "جاهزية التوجيه الإبداعي")
          copySuggestions = @(
            "المقترح المباشر: $shortCopy — حلول احترافية مصممة لنمو مشروعك.",
            "المقترح الإبداعي: انطلق بذكاء مع $chosenSvc | $shortCopy",
            "المقترح الإعلاني المختصر: $shortCopy — تواصل معنا لبدء التنفيذ."
          )
          deliverableSvg = ""
          nextStep = "انتقل إلى المرحلة 03 لتوثيق العرض وبيانات السداد والجدول الزمني."
        }
      }
      2 {
        $ref = if ($inp.transferRef) { [string]$inp.transferRef } else { "REF-LOCAL" }
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "منسق النطاق والجدول الزمني — قطاع $secTitle"
          summary = "تم توثيق مرجع السداد ($ref) واعتماد وثيقة النطاق الرقمية لقطاع «$secTitle» بالمدة الاسترشادية ($dur)."
          insights = @("مرجع السداد المسجل: $ref", "المدة الاسترشادية المقفلة: $dur", "تم تفعيل فريق التنفيذ المختص بالقطاع")
          qaChecklist = @("توثيق مرجع السداد", "اعتماد النطاق والاستثناءات", "تفعيل مسار التنفيذ")
          copySuggestions = @(); deliverableSvg = ""
          nextStep = "انتقل إلى المرحلة 04 لاستعراض مخرجات التنفيذ الأولية v1.0."
        }
      }
      3 {
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "استوديو الإنتاج والجودة الذكي — قطاع $secTitle"
          summary = "أتمّ محرك NEXORA إنتاج نسخة المعاينة الأولى (v1.0) لقطاع «$secTitle» وفق المحددات ($dims)، واجتازت قائمة فحص الجودة."
          insights = @("الإصدار المنتج: v1.0 ($chosenSvc)", "صيغ التصدير المستهدفة: $fmts", "يمكنك معاينة المخرج البصري أدناه وتحميله بصيغة SVG أو PNG")
          qaChecklist = @("فحص الجودة والتباين", "مطابقة متطلبات المرحلة 02", "جاهزية مراجعة العميل")
          copySuggestions = @(); deliverableSvg = $svgOutput
          nextStep = "انتقل إلى المرحلة 05 لاعتماد النسخة v1.0 أو إرسال ملاحظات التعديل مجمعة."
        }
      }
      4 {
        $dec = if ($inp.reviewDecision -eq "approve") { "اعتماد نهائي للنسخة" } else { "تطبيق التعديلات المجمعة وإصدار v1.1" }
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "محلل المراجعات والتعديلات — قطاع $secTitle"
          summary = "تمت معالجة قرار المراجعة («$dec») وتحويل ملاحظاتك المجمعة إلى تحديث دقيق، مع إصدار النسخة المحدّثة v1.1."
          insights = @("قرار المراجعة: $dec", "توثيق التعديلات في سجل الإصدارات", "النسخة المحدّثة جاهزة للاعتماد والتسليم النهائي")
          qaChecklist = @("تنفيذ كافة الملاحظات المجمعة", "تحديث الإصدار إلى v1.1", "جاهزية الإغلاق")
          copySuggestions = @(); deliverableSvg = $svgOutput
          nextStep = "انتقل إلى المرحلة 06 لإتمام التسليم النهائي وإغلاق المشروع."
        }
      }
      default {
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "مسؤول التسليم والإغلاق الذكي — قطاع $secTitle"
          summary = "تم إغلاق مشروع «$secTitle» بنجاح وتوثيق استلام المخرجات النهائية ($fmts) وحقوق الاستخدام المتفق عليها."
          insights = @("الحزمة المسلمة: $fmts", "تم توثيق التقييم وإذن العرض في سجل المشروع", "الخطوة التالية المقترحة: $nextRec")
          qaChecklist = @("تسليم كافة الصيغ المعتمدة", "توثيق الإغلاق النهائي", "أرشفة ملفات المشروع")
          copySuggestions = @(); deliverableSvg = ""
          nextStep = "تم اكتمال جميع المراحل بنجاح! يمكنك استكشاف باقي القطاعات أو بدء مشروع جديد."
        }
      }
    }
  } else {
    switch ($stageIdx) {
      0 {
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "AI Scope Qualifier — $secTitle"
          summary = "Your request in '$secTitle' has been qualified with an indicative turnaround of $dur."
          insights = @("Sector / Track: $secTitle ($chosenSvc)", "Deliverable formats: $fmts", "Managed via a single lead and internal QA gate")
          qaChecklist = @("Client details verified", "Scope matched to sector", "Timeline logged")
          copySuggestions = @(); deliverableSvg = ""
          nextStep = "Proceed to Stage 02 to complete detailed discovery inputs."
        }
      }
      1 {
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "AI Strategy & Brief Auditor — $secTitle"
          summary = "Audited your detailed inputs ('$dims') for '$secTitle'. Materials are ready for execution, with 3 tailored proposals below:"
          insights = @("Locked specs: $dims", "Messaging aligned with target audience", "NEXORA tip: keep high visual contrast and a clear CTA")
          qaChecklist = @("Core specs complete", "Audience & goal clear", "Creative direction ready")
          copySuggestions = @(
            "Direct: $shortCopy — Built for measurable brand growth.",
            "Creative: Grow smarter with $chosenSvc | $shortCopy",
            "Ad-ready: $shortCopy — Start your project today."
          )
          deliverableSvg = ""
          nextStep = "Proceed to Stage 03 to confirm quote and payment reference."
        }
      }
      2 {
        $ref = if ($inp.transferRef) { [string]$inp.transferRef } else { "REF-LOCAL" }
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "AI Scope & SLA Builder — $secTitle"
          summary = "Payment reference ($ref) documented. Digital SLA locked for '$secTitle' ($dur)."
          insights = @("Payment ref: $ref", "Indicative timeline: $dur", "Sector execution team activated")
          qaChecklist = @("Payment ref logged", "Scope & exclusions confirmed", "Execution active")
          copySuggestions = @(); deliverableSvg = ""
          nextStep = "Proceed to Stage 04 to review the AI-generated v1.0 preview."
        }
      }
      3 {
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "AI Production & QA Engine — $secTitle"
          summary = "NEXORA AI generated initial preview (v1.0) for '$secTitle' ($dims) and passed internal QA verification."
          insights = @("Build version: v1.0 ($chosenSvc)", "Target formats: $fmts", "Preview below and export as SVG or PNG")
          qaChecklist = @("Contrast & QA check", "Specs match Stage 02", "Ready for client review")
          copySuggestions = @(); deliverableSvg = $svgOutput
          nextStep = "Proceed to Stage 05 to approve v1.0 or submit consolidated revisions."
        }
      }
      4 {
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "AI Revision Interpreter — $secTitle"
          summary = "Processed review decision and generated updated version v1.1 incorporating your consolidated feedback."
          insights = @("Version bumped to v1.1", "Changelog recorded", "Ready for final sign-off")
          qaChecklist = @("All revision points addressed", "Version updated to v1.1", "Closure-ready")
          copySuggestions = @(); deliverableSvg = $svgOutput
          nextStep = "Proceed to Stage 06 for final handoff and project closure."
        }
      }
      default {
        return [PSCustomObject]@{
          mode = "local"; model = "NEXORA Local AI Engine v1.0"
          agentName = "AI Delivery Packager — $secTitle"
          summary = "Project '$secTitle' is closed and final assets ($fmts) and usage rights are handed off."
          insights = @("Delivered package: $fmts", "Rating & showcase permission archived", "Recommended next step: $nextRec")
          qaChecklist = @("All formats delivered", "Closure logged", "Project archived")
          copySuggestions = @(); deliverableSvg = ""
          nextStep = "All 6 stages completed! Explore other sectors or start a new project anytime."
        }
      }
    }
  }
}

try {
  while ($Listener.IsListening) {
    $Context = $Listener.GetContext()
    $Req = $Context.Request
    $Res = $Context.Response
    $Path = $Req.Url.AbsolutePath

    try {
      # API: POST /api/auth/login
      if ($Path -eq "/api/auth/login" -and $Req.HttpMethod -eq "POST") {
        $sr = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
        $body = $sr.ReadToEnd()
        $sr.Close()
        $payload = $body | ConvertFrom-Json
        $email = ([string]$payload.email).Trim().ToLowerInvariant()
        $hash = Get-PasswordHash ([string]$payload.password)

        $users = Db-GetUsers
        $matched = $users | Where-Object { ([string]$_.email).ToLowerInvariant() -eq $email -and $_.passwordHash -eq $hash } | Select-Object -First 1
        if ($null -eq $matched) {
          Send-Json $Res 401 @{ ok = $false; error = "Invalid email or password" }
          continue
        }
        $token = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
        $safeUser = [PSCustomObject]@{
          id     = $matched.id
          nameAr = $matched.nameAr
          nameEn = $matched.nameEn
          email  = $matched.email
          role   = $matched.role
        }
        $Sessions[$token] = $safeUser
        Send-Json $Res 200 @{ ok = $true; token = $token; user = $safeUser }
        continue
      }

      # API: POST /api/auth/register (Client role ONLY)
      if ($Path -eq "/api/auth/register" -and $Req.HttpMethod -eq "POST") {
        $sr = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
        $body = $sr.ReadToEnd()
        $sr.Close()
        $payload = $body | ConvertFrom-Json
        $email = ([string]$payload.email).Trim().ToLowerInvariant()
        $name = ([string]$payload.name).Trim()
        $pw = [string]$payload.password

        if ([string]::IsNullOrWhiteSpace($email) -or [string]::IsNullOrWhiteSpace($name) -or $pw.Length -lt 6) {
          Send-Json $Res 400 @{ ok = $false; error = "Name, valid email, and password (min 6 chars) required" }
          continue
        }
        $users = Db-GetUsers
        $exists = $users | Where-Object { ([string]$_.email).ToLowerInvariant() -eq $email } | Select-Object -First 1
        if ($null -ne $exists) {
          Send-Json $Res 409 @{ ok = $false; error = "Email already registered" }
          continue
        }
        $newUser = [PSCustomObject]@{
          id           = "USR-CLIENT-" + (Get-Random -Minimum 100 -Maximum 9999)
          nameAr       = $name
          nameEn       = $name
          email        = $email
          passwordHash = Get-PasswordHash $pw
          role         = "client"
          createdAt    = (Get-Date -Format "yyyy-MM-dd")
        }
        Db-InsertUser $newUser
        $token = [guid]::NewGuid().ToString("N") + [guid]::NewGuid().ToString("N")
        $safeUser = [PSCustomObject]@{
          id     = $newUser.id
          nameAr = $newUser.nameAr
          nameEn = $newUser.nameEn
          email  = $newUser.email
          role   = $newUser.role
        }
        $Sessions[$token] = $safeUser
        Send-Json $Res 201 @{ ok = $true; token = $token; user = $safeUser }
        continue
      }

      # API: GET /api/auth/me
      if ($Path -eq "/api/auth/me" -and $Req.HttpMethod -eq "GET") {
        $u = Get-SessionUser $Req
        if ($null -eq $u) {
          Send-Json $Res 401 @{ ok = $false; user = $null }
        } else {
          Send-Json $Res 200 @{ ok = $true; user = $u }
        }
        continue
      }

      # API: POST /api/auth/logout
      if ($Path -eq "/api/auth/logout" -and $Req.HttpMethod -eq "POST") {
        $auth = $Req.Headers["Authorization"]
        if (-not [string]::IsNullOrWhiteSpace($auth) -and $auth.StartsWith("Bearer ")) {
          $tok = $auth.Substring(7).Trim()
          if ($Sessions.ContainsKey($tok)) { $Sessions.Remove($tok) }
        }
        Send-Json $Res 200 @{ ok = $true }
        continue
      }

      # API: GET /api/requests (Manager sees all; Client sees own requests only)
      if ($Path -eq "/api/requests" -and $Req.HttpMethod -eq "GET") {
        $u = Get-SessionUser $Req
        if ($null -eq $u) {
          Send-Json $Res 200 @()
          continue
        }
        $list = Db-GetRequests
        if ($u.role -eq "manager") {
          Send-Json $Res 200 $list
        } else {
          $mine = @($list | Where-Object { ([string]$_.email).ToLowerInvariant() -eq ([string]$u.email).ToLowerInvariant() })
          Send-Json $Res 200 $mine
        }
        continue
      }

      # API: POST /api/requests
      if ($Path -eq "/api/requests" -and $Req.HttpMethod -eq "POST") {
        $sr = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
        $body = $sr.ReadToEnd()
        $sr.Close()
        $payload = $body | ConvertFrom-Json

        $newId = "NX-2026-" + (Get-Random -Minimum 1005 -Maximum 9999)
        $entry = [PSCustomObject]@{
          id        = $newId
          name      = [string]$payload.name
          email     = [string]$payload.email
          phone     = [string]$payload.phone
          service   = [string]$payload.service
          business  = [string]$payload.business
          budget    = [string]$payload.budget
          notes     = [string]$payload.notes
          status    = "تم الاستلام"
          createdAt = (Get-Date -Format "yyyy-MM-dd HH:mm")
        }
        Db-InsertRequest $entry
        Send-Json $Res 201 $entry
        continue
      }

      # API: PATCH /api/requests/{id} (Manager only)
      if ($Path -like "/api/requests/*" -and $Req.HttpMethod -eq "PATCH") {
        if (-not (Require-Manager $Req $Res)) { continue }
        $id = $Path.Substring("/api/requests/".Length)
        $sr = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
        $body = $sr.ReadToEnd()
        $sr.Close()
        $payload = $body | ConvertFrom-Json

        Db-UpdateRequestStatus $id ([string]$payload.status)
        Send-Json $Res 200 @{ ok = $true; id = $id; status = $payload.status }
        continue
      }

      # API: GET /api/ai/keys (Manager only)
      if ($Path -eq "/api/ai/keys" -and $Req.HttpMethod -eq "GET") {
        if (-not (Require-Manager $Req $Res)) { continue }
        $roles = Db-GetAiRoles
        $safeRoles = @()
        foreach ($r in $roles) {
          $safeAlts = @()
          foreach ($alt in $r.alternatives) {
            $has = -not [string]::IsNullOrWhiteSpace($alt.apiKey)
            $safeAlts += [PSCustomObject]@{
              slot      = $alt.slot
              provider  = $alt.provider
              model     = $alt.model
              enabled   = [bool]$alt.enabled
              hasKey    = $has
              maskedKey = if ($has) { Mask-ApiKey $alt.apiKey } else { "" }
            }
          }
          $safeRoles += [PSCustomObject]@{
            roleId          = $r.roleId
            order           = $r.order
            titleAr         = $r.titleAr
            titleEn         = $r.titleEn
            scopeAr         = $r.scopeAr
            scopeEn         = $r.scopeEn
            providerOptions = $r.providerOptions
            alternatives    = $safeAlts
            updatedAt       = $r.updatedAt
          }
        }
        Send-Json $Res 200 $safeRoles
        continue
      }

      # API: POST /api/ai/keys (Manager only)
      if ($Path -eq "/api/ai/keys" -and $Req.HttpMethod -eq "POST") {
        if (-not (Require-Manager $Req $Res)) { continue }
        $sr = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
        $body = $sr.ReadToEnd()
        $sr.Close()
        $payload = $body | ConvertFrom-Json

        $roles = Db-GetAiRoles
        $now = Get-Date -Format "yyyy-MM-dd HH:mm"

        foreach ($r in $roles) {
          if ($r.roleId -eq $payload.roleId) {
            for ($i = 0; $i -lt $r.alternatives.Count; $i++) {
              $slotNum = $r.alternatives[$i].slot
              $incoming = $payload.alternatives | Where-Object { $_.slot -eq $slotNum } | Select-Object -First 1
              if ($incoming) {
                $r.alternatives[$i].provider = [string]$incoming.provider
                $r.alternatives[$i].model    = [string]$incoming.model
                $r.alternatives[$i].enabled  = [bool]$incoming.enabled
                if ($incoming.clearKey -eq $true) {
                  $r.alternatives[$i].apiKey = ""
                } elseif (-not [string]::IsNullOrWhiteSpace($incoming.apiKey)) {
                  $r.alternatives[$i].apiKey = [string]$incoming.apiKey
                }
              }
            }
            $r.updatedAt = $now
            Db-SaveAiRoles $roles $r.roleId $r.alternatives $now
          }
        }

        Send-Json $Res 200 @{ ok = $true; roleId = $payload.roleId; updatedAt = $now }
        continue
      }

      # API: GET /api/db/status (Manager only)
      if ($Path -eq "/api/db/status" -and $Req.HttpMethod -eq "GET") {
        if (-not (Require-Manager $Req $Res)) { continue }
        $conn = Get-NeonConnString
        Send-Json $Res 200 @{
          driver    = if ($script:NeonReady) { "neon" } else { "local" }
          connected = [bool]$script:NeonReady
          host      = if ($script:NeonReady) { Get-NeonHost $conn } else { "Local JSON Files" }
          hasEnvUrl = -not [string]::IsNullOrWhiteSpace($conn)
        }
        continue
      }

      # API: POST /api/db/connect (Manager only — tests, initializes schema, seeds, and saves to .env)
      if ($Path -eq "/api/db/connect" -and $Req.HttpMethod -eq "POST") {
        if (-not (Require-Manager $Req $Res)) { continue }
        $sr = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
        $body = $sr.ReadToEnd()
        $sr.Close()
        $payload = $body | ConvertFrom-Json
        $connStr = ([string]$payload.connectionString).Trim()
        if ([string]::IsNullOrWhiteSpace($connStr) -or -not ($connStr -match "^postgres(ql)?://")) {
          Send-Json $Res 400 @{ ok = $false; error = "Invalid PostgreSQL connection string (must start with postgresql://)" }
          continue
        }
        try {
          Initialize-NeonDatabase $connStr | Out-Null
          [Environment]::SetEnvironmentVariable("NEON_DATABASE_URL", $connStr, "Process")
          $envLines = @()
          if (Test-Path $EnvFile) {
            $envLines = @(Get-Content -Path $EnvFile -Encoding utf8 | Where-Object { $_ -notmatch "^\s*NEON_DATABASE_URL\s*=" })
          }
          $envLines += "NEON_DATABASE_URL=$connStr"
          $envLines | Out-File -FilePath $EnvFile -Encoding utf8
          Send-Json $Res 200 @{ ok = $true; driver = "neon"; host = (Get-NeonHost $connStr) }
        } catch {
          $script:NeonReady = $false
          Send-Json $Res 502 @{ ok = $false; error = $_.Exception.Message }
        }
        continue
      }

      # API: GET /api/ai/status (Manager only)
      if ($Path -eq "/api/ai/status" -and $Req.HttpMethod -eq "GET") {
        if (-not (Require-Manager $Req $Res)) { continue }
        $activeKey = Get-ActiveGeminiKey
        $hasKey = -not [string]::IsNullOrWhiteSpace($activeKey)
        Send-Json $Res 200 @{
          mode  = if ($hasKey) { "gemini" } else { "local" }
          model = if ($hasKey) { "gemini-2.5-flash" } else { "NEXORA Local AI Engine v1.0" }
        }
        continue
      }

      # API: POST /api/ai/execute-stage (Manager only)
      if ($Path -eq "/api/ai/execute-stage" -and $Req.HttpMethod -eq "POST") {
        if (-not (Require-Manager $Req $Res)) { continue }
        $sr = New-Object System.IO.StreamReader($Req.InputStream, [System.Text.Encoding]::UTF8)
        $body = $sr.ReadToEnd()
        $sr.Close()
        $payload = $body | ConvertFrom-Json
        $aiResult = Invoke-NexoraAIStage $payload
        Send-Json $Res 200 $aiResult
        continue
      }

      # Static Files
      $relPath = if ($Path -eq "/") { "index.html" } else { $Path.TrimStart("/").Replace("/", "\") }
      $fullPath = [System.IO.Path]::GetFullPath((Join-Path $Root $relPath))
      if (-not $fullPath.StartsWith($Root, [System.StringComparison]::OrdinalIgnoreCase)) {
        $Res.StatusCode = 403
        $Res.Close()
        continue
      }
      if (-not (Test-Path $fullPath -PathType Leaf)) {
        $fullPath = Join-Path $Root "index.html"
      }

      $ext = [System.IO.Path]::GetExtension($fullPath).ToLowerInvariant()
      $Res.ContentType = if ($MimeTypes.ContainsKey($ext)) { $MimeTypes[$ext] } else { "application/octet-stream" }
      $bytes = [System.IO.File]::ReadAllBytes($fullPath)
      $Res.StatusCode = 200
      $Res.ContentLength64 = $bytes.Length
      $Res.OutputStream.Write($bytes, 0, $bytes.Length)
      $Res.Close()
    }
    catch {
      $Res.StatusCode = 500
      $Res.Close()
    }
  }
}
finally {
  $Listener.Stop()
  $Listener.Close()
}
