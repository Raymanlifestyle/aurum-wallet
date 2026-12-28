# Aurum wallet

A responsive account website backed by Supabase Auth and PostgreSQL. The browser uses only the Supabase project URL and public anon key. Row-level security protects account data, while audited database functions perform approvals and balance changes.

## Configure Supabase

1. Create a Supabase project.
2. Run [`supabase/migrations/20261228010000_wallet_users.sql`](supabase/migrations/20261228010000_wallet_users.sql) in the Supabase SQL Editor.
3. In **Authentication → URL Configuration**, set the production site URL and add the local development URL (for example `http://localhost:4173`) to the allowed redirect URLs.
4. Copy the project URL and **anon/public** key into `config.js`:

   ```js
   window.AURUM_CONFIG = {
     supabaseUrl: "https://YOUR_PROJECT_REF.supabase.co",
     anonKey: "YOUR_SUPABASE_ANON_PUBLIC_KEY",
   };
   ```

5. Enable email confirmation in Supabase Auth and configure SMTP/email templates before accepting registrations.
6. Register the account that should administer the site, confirm its email, then promote it from the Supabase SQL Editor:

   ```sql
   insert into public.user_roles (user_id, role)
   select id, 'admin'
   from auth.users
   where lower(email) = lower('admin@example.com')
   on conflict (user_id) do update set role = excluded.role;
   ```

   Admin roles are stored in a protected database table; signup metadata cannot grant administrator access.

## Run locally

```sh
python3 -m http.server 4173
```

Open `http://localhost:4173`. Serve the site over HTTPS in production. `config.js` contains public client configuration only; never put a Supabase `service_role` key in browser code.

## Account and administrator features

- Email/password registration and sign-in, email confirmation, password recovery, and sign-out use Supabase Auth.
- Users can view their server-backed balance and history, select USD or BTC while their balance is zero and they have no pending requests, and submit deposit or withdrawal requests.
- Requests stay pending until administrator review. Approval/rejection, status changes, balance adjustments, settings changes, and announcements are performed by guarded PostgreSQL functions and written to the audit log.
- Row-level security limits users to their own records. Administrators receive cross-account access only through a role assigned directly in the database.

## Payment and operations limits

This site records wallet requests and account bookkeeping; it does not connect to a bank, blockchain, custody provider, or payment processor. A request is not proof of payment, and approving it only updates the database ledger. Connect and audit a suitable payment/custody provider before using real funds. The website deliberately does not use realtime subscriptions.
