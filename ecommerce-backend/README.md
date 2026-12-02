# Ecommerce backend

The backend is JavaScript and stores data in a local SQLite database. No database server or connection setup is needed.

## Run locally

Install Node.js 22 or newer, then run these commands from this directory:

```sh
npm install
npm start
```

The API starts at `http://localhost:8000`. The `ecommerce.db` file is created automatically next to `main.js` the first time the server starts, along with a small sample catalog. Products you add or edit are saved in that database.

## Optional configuration

Set `PORT` to change the API port. Set `JWT_SECRET` to a private value before deployment; local development uses a built-in development-only secret. To enable the existing admin-promotion endpoint, set `ADMIN_SECRET`, register an account, then call:

```text
POST /users/make-admin?email=you@example.com&secret=your-admin-secret
```

The database file can be placed elsewhere by setting `DB_PATH`.
