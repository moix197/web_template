"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.sendWorkspaceInviteEmail = sendWorkspaceInviteEmail;
exports.getMailer = getMailer;
var nodemailer_1 = require("nodemailer");
var config_1 = require("./config");
function getMailer() {
    var _a = (0, config_1.getMailConfig)(), mailUser = _a.mailUser, mailPassword = _a.mailPassword;
    var user = mailUser;
    var pass = mailPassword;
    // SMTP over SSL (Gmail)
    var transporter = nodemailer_1.default.createTransporter({
        host: "smtp.gmail.com",
        port: 465,
        secure: true,
        auth: { user: user, pass: pass },
    });
    return transporter;
}
function sendWorkspaceInviteEmail(_a) {
    return __awaiter(this, arguments, void 0, function (_b) {
        var _c, mailUser, emailFrom, transporter, from, html, info;
        var to = _b.to, workspaceName = _b.workspaceName, approveUrl = _b.approveUrl;
        return __generator(this, function (_d) {
            switch (_d.label) {
                case 0:
                    _c = (0, config_1.getMailConfig)(), mailUser = _c.mailUser, emailFrom = _c.emailFrom;
                    transporter = getMailer();
                    from = mailUser || emailFrom;
                    html = "\n    <div style=\"font-family:system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif;line-height:1.5\">\n      <h2>You've been invited to join <span style=\"color:#3b82f6\">".concat(escapeHtml(workspaceName), "</span></h2>\n      <p>The workspace owner approved your request. Click the button below to join.</p>\n      <p>\n        <a href=\"").concat(approveUrl, "\" style=\"display:inline-block;padding:10px 16px;border-radius:8px;text-decoration:none;background:#3b82f6;color:white\">\n          Join workspace\n        </a>\n      </p>\n      <hr style=\"border:none;border-top:1px solid #eee;margin:16px 0\"/>\n      <p style=\"color:#6b7280;font-size:12px\">If the button doesn't work, paste this link in your browser:<br>").concat(approveUrl, "</p>\n    </div>\n  ");
                    return [4 /*yield*/, transporter.sendMail({
                            from: from,
                            to: to,
                            subject: "You're invited to join ".concat(workspaceName),
                            html: html,
                        })];
                case 1:
                    info = _d.sent();
                    // Nodemailer returns messageId & server response:
                    return [2 /*return*/, { messageId: info.messageId, response: info.response }];
            }
        });
    });
}
// very small HTML escaper for safety in templates
function escapeHtml(s) {
    return s.replace(/[&<>"']/g, function (m) {
        return ({
            "&": "&amp;",
            "<": "&lt;",
            ">": "&gt;",
            '"': "&quot;",
            "'": "&#39;",
        }[m]);
    });
}
