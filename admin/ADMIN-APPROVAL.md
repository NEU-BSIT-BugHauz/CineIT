# Admin access approval
1. Register a regular CineIT account and sign in. Customer email confirmation is optional when disabled in Supabase Auth.
2. Choose **Request / Review Admin Access**, then **Request admin access**.
3. Supabase creates one pending application per account. The Edge Function sends a notification to the designated reviewer, elias.asne@neu.edu.ph.
4. The reviewer is the explicitly assigned Auth user ID of the existing school account. Sign in with that account and open the review page. Never automatically assign reviewers by email alone. When customer email confirmation is disabled, the reviewer must independently verify the applicant’s identity before approval. The link in the notification does not grant access. Approval grants dashboard membership; rejection does not.
5. Existing admin accounts are unchanged. No employee number is needed.

## Configure EmailJS (one-time)
Create a **separate** EmailJS template with a fixed recipient elias.asne@neu.edu.ph, a subject such as "CineIT admin application", and plain-text body:
- Applicant: {{applicant_email}}
- Request ID: {{request_id}}
- Review: {{review_url}}

Use the existing connected EmailJS service. Enable server-side requests/private key authentication in EmailJS as required. Put these values in Supabase **Edge Functions → Secrets**, never in GitHub or browser code:
- EMAILJS_SERVICE_ID
- EMAILJS_ADMIN_TEMPLATE_ID (the new template)
- EMAILJS_PUBLIC_KEY
- EMAILJS_PRIVATE_KEY

Apply the admin approval migration and deploy the admin-request Edge Function. If secrets are missing, the request is still saved and can be reviewed, but no notification is sent. Retry the notification after configuration. Delivery failures allow up to three attempts, two minutes apart, via the request page. A provider acceptance is not proof of inbox delivery. A rejected application is terminal; a new application requires reviewer intervention.
