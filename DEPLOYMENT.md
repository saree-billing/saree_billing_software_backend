# Production deployment

This repository contains the Node.js/Express API and Prisma migrations. Never
commit `.env`, database passwords, JWT secrets, customer data, or database
dumps.

## Required server environment

Create `/etc/saree-billing/backend.env` with mode `600`:

```env
NODE_ENV=production
PORT=4000
DATABASE_URL=postgresql://APP_USER:URL_ENCODED_PASSWORD@DB_HOST:5432/DB_NAME?schema=public&connection_limit=15&pool_timeout=20&connect_timeout=15
JWT_SECRET=64_OR_MORE_RANDOM_HEX_CHARACTERS
SESSION_COOKIE_NAME=sb_session
SESSION_TTL_HOURS=8
COOKIE_SECURE=true
FRONTEND_ORIGIN=https://billing.example.com
BCRYPT_ROUNDS=12
LOGIN_RATE_LIMIT_MAX=10
LOGIN_RATE_LIMIT_WINDOW_MINUTES=15
```

Encode special characters in the database password (`@` becomes `%40`, `#`
becomes `%23`, and so on). Generate a new JWT secret:

```bash
openssl rand -hex 32
```

Use a dedicated PostgreSQL application role. Do not use a superuser.

## Deploy

```bash
sudo mkdir -p /opt/saree-billing
sudo chown "$USER":"$USER" /opt/saree-billing
git clone https://github.com/saree-billing/saree_billing_software_backend.git /opt/saree-billing/backend
cd /opt/saree-billing/backend
npm ci
npx prisma generate
npx prisma migrate deploy
npm run build
```

Do **not** run `npm run seed` in production: it creates the development
`admin/admin` account. Create a strong production admin through the approved
administration procedure before exposing the service.

## systemd

Create `/etc/systemd/system/saree-billing-api.service`:

```ini
[Unit]
Description=Saree Billing API
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=saree
WorkingDirectory=/opt/saree-billing/backend
EnvironmentFile=/etc/saree-billing/backend.env
ExecStart=/usr/bin/node dist/server.js
Restart=on-failure
RestartSec=5
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

Start it:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now saree-billing-api
curl http://127.0.0.1:4000/health
```

## Reverse proxy

Serve the frontend and proxy `/api/` to `http://127.0.0.1:4000`. Use HTTPS
with a single public origin so the HttpOnly session cookie works reliably.
Set `FRONTEND_ORIGIN` to that exact HTTPS origin, including the scheme and
port when applicable.

## Verification

1. Confirm `/health` reports the database as up.
2. Open the frontend login page.
3. Create a weaver and inventory item.
4. Create and print an Account 1 bill.
5. Reprint it and confirm the invoice number is unchanged.
6. Confirm Account 2 remains disabled until its real invoice sample is supplied.
7. Configure PostgreSQL backups and test a restore.
