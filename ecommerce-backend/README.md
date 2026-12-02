# Ecommerce backend

The backend is a JavaScript API backed by hosted PostgreSQL. It creates its tables and adds a sample catalog on first startup.

For a free hosted database, create a PostgreSQL project with [Neon](https://neon.com/). Copy its pooled connection string from the **Connect** dialog into `DATABASE_URL`. Treat that connection string as a secret.

## Run locally

Install Node.js 22 or newer and create a PostgreSQL database. Set these environment variables in a local `.env` file:

```env
DATABASE_URL=your-postgresql-connection-string
JWT_SECRET=your-private-jwt-secret
ADMIN_SECRET=your-private-admin-secret
```

Keep `.env` private and do not commit it. Then run these commands from this directory:

```sh
npm install
npm start
```

The API starts at `http://localhost:8000`. `DATABASE_URL` is required; the service will fail to start if it is missing or the database cannot be reached.

## Optional configuration

Set `PORT` to change the API port. Set strong, private `JWT_SECRET` and `ADMIN_SECRET` values in production. To promote a registered account, call:

```text
POST /users/make-admin?email=you@example.com&secret=your-admin-secret
```

On Render, set `DATABASE_URL` to your PostgreSQL provider's connection string. A persistent Render disk and `DB_PATH` are not needed.
