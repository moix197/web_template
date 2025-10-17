module.exports = {
  apps: [
    {
      name: "staging-web-app",
      cwd: "./apps/base-app",
      script: "node_modules/.bin/next",
      args: "start -p 3000",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "2G",
      env_file: "../../.env.local",
      error_file: "../../../logs/staging-web-app-error.log",
      out_file: "../../../logs/staging-web-app-out.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      merge_logs: true,
    },
    {
      name: "staging-realtime-server",
      cwd: "./packages/realtime-server",
      script: "dist/index.js",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "1G",
      env_file: "../../.env.local",
      error_file: "../../../logs/staging-realtime-error.log",
      out_file: "../../../logs/staging-realtime-out.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      merge_logs: true,
    }
  ]
}
