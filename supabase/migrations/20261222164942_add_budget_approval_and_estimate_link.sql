/*
# Add budget approval tracking and estimate link to yacht budgets

1. Plain-English explanation
- Yacht budgets (the yearly budgets on each yacht card in Admin) currently have no
  "approved" state. This migration adds that state plus a link to the estimate the
  budget was sent to.
- A manager/staff/master can click "Approve Budget" on the yacht card. This records
  WHO approved it (from the signed-in session, not from the browser) and WHEN.
- After a budget is approved, a "Send to Estimate" action creates one draft estimate
  from the budget's packages. The budget stores that estimate's id so the action can
  only ever run once per budget, and so the yacht card can show which estimate was created.
- Existing estimates attached to the budget (off-season estimates) are NOT touched by
  any of this — they are already estimates.

2. Modified tables
- `yacht_budgets`:
  - `approved_at` (timestamptz, nullable) — when the budget was approved. NULL = not yet approved.
  - `approved_by` (uuid, nullable) — the signed-in user who approved it.
  - `estimate_id` (uuid, nullable) — the draft estimate created from this budget, if any.
  - `estimate_created_at` (timestamptz, nullable) — when the estimate was created.

3. Security changes
- `yacht_budgets` already has RLS with company-scoped policies for staff/manager/master.
- The new columns are updated only through a SECURITY DEFINER function (see the app
  change), so no new policies are needed. Existing SELECT visibility applies to the
  new columns automatically.
- Grants: authenticated already has SELECT/UPDATE on this table via prior migrations,
  so nothing new is granted here.

4. Important notes
- Idempotent: uses conditional column additions. Safe to re-run.
- No data is modified or removed.
*/

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'yacht_budgets' AND column_name = 'approved_at'
  ) THEN
    ALTER TABLE public.yacht_budgets ADD COLUMN approved_at timestamptz;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'yacht_budgets' AND column_name = 'approved_by'
  ) THEN
    ALTER TABLE public.yacht_budgets ADD COLUMN approved_by uuid;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'yacht_budgets' AND column_name = 'estimate_id'
  ) THEN
    ALTER TABLE public.yacht_budgets ADD COLUMN estimate_id uuid;
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'yacht_budgets' AND column_name = 'estimate_created_at'
  ) THEN
    ALTER TABLE public.yacht_budgets ADD COLUMN estimate_created_at timestamptz;
  END IF;
END $$;
