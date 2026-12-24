/** What a program needs from the computer to start at all. Nothing else of this computer reaches the app. */
const FROM_THE_COMPUTER = ["PATH", "Path", "SystemRoot", "SystemDrive", "ComSpec", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LOCALAPPDATA", "APPDATA", "CI"];

/**
 * The settings of the app under test: only made-up values. With
 * `__NEXT_PROCESSED_ENV` Next.js believes the settings files are read already,
 * so a developer's own file is never applied.
 *
 * @param {Record<string, string>} settings
 * @returns {NodeJS.ProcessEnv & { NODE_ENV: "production" }}
 */
export function cleanEnv(settings) {
    const needed = Object.entries(process.env).filter(([name]) => FROM_THE_COMPUTER.includes(name));
    return { ...Object.fromEntries(needed), NEXT_TELEMETRY_DISABLED: "1", __NEXT_PROCESSED_ENV: "true", ...settings, NODE_ENV: "production" };
}
