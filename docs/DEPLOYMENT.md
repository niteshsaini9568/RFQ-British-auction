# Deployment

| Part | Platform | Source folder |
|---|---|---|
| Frontend (React SPA) | Vercel | `frontend/` |
| Backend API (Express) | Render web service | `backend/` |
| Database (PostgreSQL) | Render PostgreSQL | created by `render.yaml` |

The two connect through two environment variables:
- **`VITE_API_URL`** (Vercel) tells the frontend where the API is.
- **`CORS_ORIGIN`** (Render) tells the API which website may call it.

## 1. Push the code to GitHub

```bash
git init
git add .
git commit -m "Initial commit: RFQ British auction"
git branch -M main
git remote add origin https://github.com/<your-user>/rfq-british-auction.git
git push -u origin main
```

`.gitignore` already excludes `node_modules/`, `dist/`, local data (`backend/pgdata/`) and `.env` files.

## 2. Deploy the backend and database on Render

1. Render dashboard → **New → Blueprint** → connect the GitHub repository.
2. Render reads `render.yaml` and shows two resources: `rfq-auction-api` (web service) and `rfq-auction-db` (PostgreSQL).
3. It asks for `CORS_ORIGIN`. You don't know the Vercel URL yet: enter `http://localhost:5173` for now (it is updated in step 4).
4. Click **Apply** and wait until the service shows **Live**.
5. Copy the service URL, e.g. `https://rfq-auction-api.onrender.com`, and check `https://rfq-auction-api.onrender.com/api/health` returns `{"ok":true,…}`.
6. On first start the empty database is filled with demo auctions, and `https://rfq-auction-api.onrender.com/api/rfqs` lists them.

<details>
<summary>Without the blueprint (manual setup)</summary>

1. **New → PostgreSQL**: name `rfq-auction-db`, plan Free → Create. Copy its **Internal Database URL**.
2. **New → Web Service** → select the repository, then set:
   - Root Directory: `backend`
   - Runtime: Node · Build Command: `npm ci` · Start Command: `npm start`
   - Health Check Path: `/api/health`
   - Environment: `NODE_ENV=production`, `DATABASE_URL=<Internal Database URL>`, `CORS_ORIGIN=http://localhost:5173`
</details>

## 3. Deploy the frontend on Vercel

1. Vercel dashboard → **Add New → Project** → import the same repository.
2. **Root Directory**: `frontend` (Framework Preset: Vite is detected; build `npm run build`, output `dist`).
3. **Environment Variables**: `VITE_API_URL` = the Render URL from step 2, e.g. `https://rfq-auction-api.onrender.com` (no `/api`, no trailing slash).
4. **Deploy**, then copy the production URL, e.g. `https://rfq-british-auction.vercel.app`.

## 4. Connect them

1. Render → `rfq-auction-api` → **Environment** → set `CORS_ORIGIN` to the Vercel URL, e.g. `https://rfq-british-auction.vercel.app` (no trailing slash).
   To allow more than one origin, separate them with commas.
2. **Save changes**. Render redeploys the API.

## 5. Verify

1. Open the Vercel URL. The auction list loads with the demo auctions.
2. Create an RFQ, open it, and submit a bid.
3. In the browser DevTools → Network, requests go to `…onrender.com/api/…` with status 200/201 and no CORS errors.

## Notes

- **Free Render services sleep** after about 15 minutes without traffic. The first request after that takes up to a minute; the page shows the loading state until the API answers.
- **Free Render PostgreSQL databases expire** after a limited period (see Render's current free-tier terms). Upgrade the plan, or point `DATABASE_URL` at another PostgreSQL provider (for example Neon, with `?sslmode=require` in the URL).
- `VITE_API_URL` is built into the frontend. After changing it in Vercel, **redeploy** the frontend.
- Vercel preview deployments get their own URLs. Add one to `CORS_ORIGIN` if you want to test a preview against the API.
- **Demo data** loads only when the database is empty. Its Active auction stays open for 23 hours from loading. To reset it (this deletes all RFQs and bids), run the seed from your computer with the database's **External Database URL** (Render → database → Connections), adding `?sslmode=require`:
  ```bash
  cd backend
  DATABASE_URL="postgres://...?sslmode=require" npm run seed
  ```

## Troubleshooting

| Symptom | Fix |
|---|---|
| Page shows "Couldn’t load auctions" and DevTools shows a CORS error | `CORS_ORIGIN` on Render must equal the Vercel URL exactly: `https://`, no trailing slash |
| Requests go to `vercel.app/api/…` and return 404 | `VITE_API_URL` is missing in Vercel: add it and redeploy |
| Render deploy fails with `DATABASE_URL is required in production` | Set `DATABASE_URL` on the web service (Internal Database URL of the Render database) |
| First load takes ~1 minute | The free Render service was asleep; later requests are fast |
