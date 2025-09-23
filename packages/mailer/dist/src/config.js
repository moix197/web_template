"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.setMailConfig = setMailConfig;
exports.getMailConfig = getMailConfig;
var config = { mailUser: "", mailPassword: "", emailFrom: "" };
function setMailConfig(_a) {
    var _b = _a.mailUser, mailUser = _b === void 0 ? "" : _b, _c = _a.mailPassword, mailPassword = _c === void 0 ? "" : _c, _d = _a.emailFrom, emailFrom = _d === void 0 ? "" : _d;
    if (mailUser) {
        config.mailUser = mailUser;
    }
    if (mailPassword) {
        config.mailPassword = mailPassword;
    }
    if (emailFrom) {
        config.emailFrom = emailFrom;
    }
}
function getMailConfig() {
    return config;
}
