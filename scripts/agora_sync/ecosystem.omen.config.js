module.exports = {
    apps: [
        {
            name: 'pedidos-agora-sync',
            script: './scripts/agora_sync/sync_agora_omen.js',
            args: '--daemon',
            autorestart: true,
            watch: false,
            max_memory_restart: '256M',
            env: {
                NODE_ENV: 'production',
                TZ: 'Europe/Madrid'
            }
        }
    ]
};
