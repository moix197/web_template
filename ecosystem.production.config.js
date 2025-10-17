module.exports = {
  apps: [
    {
      name: "production-web-app",
      cwd: "./apps/base-app",
      script: "node_modules/.bin/next",
      args: "start -p 3000",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "2G",
      env_file: "../../.env.local",
      error_file: "../../../logs/production-web-app-error.log",
      out_file: "../../../logs/production-web-app-out.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      merge_logs: true,
    },
    {
      name: "production-realtime-server",
      cwd: "./packages/realtime-server",
      script: "dist/index.js",
      instances: 1,
      autorestart: true,
      watch: false,
      max_memory_restart: "1G",
      env_file: "../../.env.local",
      error_file: "../../../logs/production-realtime-error.log",
      out_file: "../../../logs/production-realtime-out.log",
      log_date_format: "YYYY-MM-DD HH:mm:ss Z",
      merge_logs: true,
    }
  ]
}
