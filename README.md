# Taj Tour & Travels

A Node.js tour-booking website with MongoDB booking requests, an admin workspace, and Excel invoices/backups.

## Run locally

1. Install Node.js 20 or newer and MongoDB (local or MongoDB Atlas).
2. Copy `.env.example` to `.env` and set `MONGODB_URI` and a long, private `ADMIN_TOKEN`.
3. Install dependencies and start the app:

   ```sh
   npm install
   npm start
   ```

4. Open `http://localhost:3000`. Booking requests are stored in MongoDB. Use **Travel team sign in** at the bottom of the site to review them and issue invoices.

When an invoice is issued, the app writes an individual invoice workbook and appends the booking and payment details to `tour-bookings-backup.xlsx`. It only removes the MongoDB booking after both Excel files are saved successfully. If archiving fails, the booking remains available for retry.

## Deploy to Render

1. Push this repository to GitHub and create a Render Blueprint from `render.yaml`.
2. Set `MONGODB_URI` to your MongoDB Atlas connection string and set `ADMIN_TOKEN` to a strong random secret in the Render dashboard.
3. Keep the Render persistent disk mounted at `/var/data`; the Blueprint sets `BACKUP_DIR` to `/var/data/backups`. The disk is required because Render's ordinary application filesystem is ephemeral.
4. Deploy. Render uses `npm ci` and `npm start`; `/healthz` checks database readiness.

The Blueprint uses Render's Starter web-service plan so the persistent disk can be attached; check current Render pricing before deploying.

The admin token is sent over HTTPS as a bearer token and held only in the current browser tab's session storage. Do not share it with customers.

## Invoice template

Invoices are generated as `.xlsx` workbooks with the booking reference, traveler, route, dates, total, advance, and balance. The workbook attachment mentioned in the original request was not present in the available project files, so the current invoice uses a clean Taj Tour & Travels layout rather than an exact copy. Add the reference workbook if the invoice needs to match it precisely.