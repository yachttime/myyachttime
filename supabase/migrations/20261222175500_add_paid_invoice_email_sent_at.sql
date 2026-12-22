/*
# Track automatic paid-invoice receipt emails

1. Plain-English explanation
- When an invoice is paid in full, the system now automatically emails the customer the
  stamped "PAID IN FULL" copy of their invoice (the same receipt staff could previously
  only send manually from the Invoices screen).
- This change adds a single timestamp column so the system can remember that the paid copy
  was already emailed, guaranteeing the customer never receives it twice.

2. Modified tables
- `estimating_invoices`: new nullable column `paid_invoice_email_sent_at`
  (timestamp with time zone). It is filled automatically by the payment webhook right
  after the paid copy is emailed. A NULL value means the paid copy has not been sent yet.

3. Security changes
- No RLS changes: the column is written only by server-side code using the service role.
- Explicit UPDATE grant on this one column for the service role.

4. Important notes
- No existing rows are modified; the column starts empty for every invoice.
*/

ALTER TABLE public.estimating_invoices
  ADD COLUMN IF NOT EXISTS paid_invoice_email_sent_at timestamptz;

GRANT UPDATE (paid_invoice_email_sent_at) ON public.estimating_invoices TO service_role;
