module.exports = {
  apps: [
    {
      name: "autodeal-affiliate-hub",
      script: "server.js",
      env: {
        NODE_ENV: "production",
        PORT: "3000"
      },
      max_memory_restart: "300M",
      time: true
    }
  ]
};
