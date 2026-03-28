import { google } from "googleapis";
import { OAuth2Client } from "google-auth-library";
import { getEmailIntegrationsConfig } from "../../config";

export function buildGmailOAuth2Client(): OAuth2Client {
    const cfg = getEmailIntegrationsConfig();
    return new google.auth.OAuth2(
        cfg.gmail.clientId,
        cfg.gmail.clientSecret,
        cfg.gmail.redirectUri
    );
}
