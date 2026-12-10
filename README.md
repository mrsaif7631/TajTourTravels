# Taj Tour & Travels

A Node.js tour-booking website with MongoDB booking requests, an admin workspace, and downloadable PDF invoices.

## Run locally

1. Install Node.js 20 or newer and MongoDB (local or MongoDB Atlas).
2. Copy `.env.example` to `.env` and set `MONGODB_URI` and a long, private `ADMIN_TOKEN`.
3. Install dependencies and start the app:

   ```sh
   npm install
   npm start
   ```

4. Open `http://localhost:3000`. Booking requests are stored in MongoDB. Customers submit trip requests through a guided two-step form. Open `/admin` to sign in to the private travel team dashboard, review requests, prepare or update invoices, create manual bills, and share approved-bill links with customers.

When an invoice is approved, the app creates a professional PDF in the backup directory and appends booking and payment details to the internal `tour-bookings-backup.xlsx` ledger. PDF filenames use the format `TJ-<booking-reference>_yyyy-mm-dd hh;mm.pdf`, with the saved generation time in India Standard Time. The admin can share a private customer page link; the customer must also enter the phone number used for the request. Customers can download the invoice for one hour after approval. After that, the booking record is removed from MongoDB by a TTL index, and the customer is asked to contact the travel team for the archived PDF. MongoDB's TTL monitor may take up to about a minute after the expiry time to remove the record.

The customer request form collects trip, contact, and billing details. Customers may request an individual bill or provide a company name, GSTIN, and billing address; the travel team confirms the final tax treatment and service details before approving the bill.

## Deploy to Render

1. Push this repository to GitHub and create a Render Blueprint from `render.yaml`.
2. Set `MONGODB_URI` to your MongoDB Atlas connection string and set `ADMIN_TOKEN` to a strong random secret in the Render dashboard.
3. Keep the Render persistent disk mounted at `/var/data`; the Blueprint sets `BACKUP_DIR` to `/var/data/backups`. The disk is required because Render's ordinary application filesystem is ephemeral.
4. Deploy. Render uses `npm ci` and `npm start`; `/healthz` checks database readiness.

The Blueprint uses Render's Starter web-service plan so the persistent disk can be attached; check current Render pricing before deploying.

The admin token is sent over HTTPS as a bearer token and held only in the current browser tab's session storage. Do not share it with customers.

## Manual bills

The admin workspace offers two manual bill types: an RCM invoice with 5% GST added and then deducted from the provider's net receivable, or a regular invoice with 18% GST added. Select the bill type before generating; each PDF is archived in the backup directory and recorded in `tour-bookings-backup.xlsx`.

## Invoice template

Customer invoices are generated as professional, one-page `.pdf` tax invoices containing the booking reference, traveler, route, dates, billable road distance, vehicle, itemized charges, GST, advance, and balance. The travel team can edit an approved invoice, choose one-way or round-trip billing, add package or incidental charges, change the GST rate and place of supply, and optionally enter bank, UPI, or payment reference details before downloading the PDF. Payment details are blank by default and only entered values are printed. By default, city geocoding and driving routes use the public OpenStreetMap Nominatim and OSRM services, and the city names are sent to those services. These public endpoints have usage limits and no production SLA; configure `DISTANCE_GEOCODING_URL` and `DISTANCE_ROUTING_URL` to use suitable hosted services at scale. Excel is only used for the internal invoice ledger, not the downloadable customer invoice.