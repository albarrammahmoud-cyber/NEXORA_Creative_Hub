module.exports = {
  authLogin: require("../api/auth/login.js"),
  authRegister: require("../api/auth/register.js"),
  authMe: require("../api/auth/me.js"),
  authLogout: require("../api/auth/logout.js"),
  authChangePassword: require("../api/auth/change-password.js"),
  requestsIndex: require("../api/requests/index.js"),
  requestsById: require("../api/requests/[id].js"),
  aiKeys: require("../api/ai/keys.js"),
  aiStatus: require("../api/ai/status.js"),
  aiExecuteStage: require("../api/ai/execute-stage.js"),
  dbStatus: require("../api/db/status.js"),
  dbConnect: require("../api/db/connect.js")
};
