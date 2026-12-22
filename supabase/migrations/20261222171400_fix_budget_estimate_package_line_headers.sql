/*
# Fix package line display when sending a budget to an estimate

1. Plain-English explanation
- Fixes the approved-budget conversion so each package creates exactly one package header.
- Keeps labor and part rows as normal estimate lines beneath that header.
- Uses catalog descriptions when a stored display part number is blank.
- Repairs only estimates that were generated from a yacht budget, leaving unrelated estimates unchanged.

2. Modified function
- Replaces `send_budget_to_estimate(p_budget_id uuid)` with corrected package-header and part-description handling.
- The approval, company, one-time-send, pricing, tax, surcharge, and estimate-link checks remain unchanged.

3. Data repair
- Finds estimate line items belonging to estimates linked from `yacht_budgets`.
- Removes the package-header marker from generated part lines.
- Restores each part description from its package source and catalog fallback.

4. Security
- Keeps the function `SECURITY DEFINER` with a fixed `public` search path.
- Keeps execution restricted to authenticated users.

5. Important notes
- No estimates are deleted or recreated.
- Existing estimate totals are not changed by the repair; only incorrect line display fields are corrected.
*/

CREATE OR REPLACE FUNCTION public.send_budget_to_estimate(p_budget_id uuid)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_user_company uuid;
  v_budget record;
  v_yacht_name text;
  v_estimate_id uuid;
  v_estimate_number text;
  v_settings record;
  v_item_row record;
  v_labor_row record;
  v_part_row record;
  v_task_id uuid;
  v_line_order int;
  v_subtotal numeric;
  v_taxable_subtotal numeric;
  v_surchargeable_subtotal numeric;
  v_shop_supplies_amount numeric;
  v_park_fees_amount numeric;
  v_surcharge_amount numeric;
  v_calculated_surcharge numeric;
  v_sales_tax_amount numeric;
  v_total numeric;
BEGIN
  v_user_id := auth.uid();
  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to send a budget to an estimate';
  END IF;

  SELECT COALESCE(selected_company_id, company_id) INTO v_user_company
  FROM user_profiles WHERE user_id = v_user_id LIMIT 1;

  SELECT b.* INTO v_budget FROM yacht_budgets b WHERE b.id = p_budget_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Budget not found';
  END IF;

  IF v_budget.company_id IS NOT NULL AND v_user_company IS NOT NULL
     AND v_budget.company_id <> v_user_company THEN
    RAISE EXCEPTION 'This budget belongs to a different company';
  END IF;

  IF v_budget.approved_at IS NULL THEN
    RAISE EXCEPTION 'This budget has not been approved yet';
  END IF;

  IF v_budget.estimate_id IS NOT NULL THEN
    RAISE EXCEPTION 'This budget was already sent to an estimate';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM yacht_budget_items
    WHERE budget_id = p_budget_id AND item_type = 'package'
  ) THEN
    RAISE EXCEPTION 'This budget has no packages to send to an estimate';
  END IF;

  SELECT name INTO v_yacht_name FROM yachts WHERE id = v_budget.yacht_id;
  v_estimate_number := generate_estimate_number();

  SELECT * INTO v_settings FROM estimate_settings LIMIT 1;

  INSERT INTO estimates (
    estimate_number, yacht_id, is_retail_customer, status,
    subtotal, sales_tax_rate, sales_tax_amount,
    shop_supplies_rate, shop_supplies_amount,
    park_fees_rate, park_fees_amount,
    surcharge_rate, surcharge_cap, surcharge_amount,
    total_amount, notes, work_title,
    created_by, company_id, is_offseason
  ) VALUES (
    v_estimate_number, v_budget.yacht_id, false, 'draft',
    0, COALESCE(v_settings.sales_tax_rate, 0), 0,
    COALESCE(v_settings.shop_supplies_rate, 0), 0,
    COALESCE(v_settings.park_fees_rate, 0), 0,
    COALESCE(v_settings.surcharge_rate, 0), v_settings.surcharge_cap, 0,
    0,
    'Generated from the approved ' || v_budget.budget_year || ' budget.',
    v_yacht_name || ' ' || v_budget.budget_year || ' Budget Work',
    v_user_id, v_budget.company_id, false
  )
  RETURNING id INTO v_estimate_id;

  v_subtotal := 0;
  v_taxable_subtotal := 0;
  v_surchargeable_subtotal := 0;

  FOR v_item_row IN
    SELECT id, source_id, name, quantity
    FROM yacht_budget_items
    WHERE budget_id = p_budget_id AND item_type = 'package'
    ORDER BY created_at, id
  LOOP
    INSERT INTO estimate_tasks (
      estimate_id, task_name, task_overview, task_order,
      apply_surcharge, company_id
    ) VALUES (
      v_estimate_id,
      v_item_row.name,
      'From approved ' || v_budget.budget_year || ' budget',
      (SELECT COALESCE(MAX(task_order), -1) + 1 FROM estimate_tasks WHERE estimate_id = v_estimate_id),
      true,
      v_budget.company_id
    )
    RETURNING id INTO v_task_id;

    v_line_order := 0;

    INSERT INTO estimate_line_items (
      estimate_id, task_id, line_type, description, quantity, unit_price,
      total_price, is_taxable, labor_code_id, part_id, line_order,
      work_details, package_header, company_id
    ) VALUES (
      v_estimate_id, v_task_id, 'labor', '', 0, 0, 0, false,
      NULL, NULL, v_line_order,
      (SELECT description FROM estimate_packages WHERE id = v_item_row.source_id),
      v_item_row.name,
      v_budget.company_id
    );
    v_line_order := v_line_order + 1;

    FOR v_labor_row IN
      SELECT l.description, l.hours, l.rate, l.labor_code_id,
             COALESCE(lc.is_taxable, false) AS is_taxable
      FROM estimate_package_labor l
      LEFT JOIN labor_codes lc ON lc.id = l.labor_code_id
      WHERE l.package_id = v_item_row.source_id
    LOOP
      INSERT INTO estimate_line_items (
        estimate_id, task_id, line_type, description, quantity, unit_price,
        total_price, is_taxable, labor_code_id, part_id, line_order, company_id
      ) VALUES (
        v_estimate_id, v_task_id, 'labor',
        v_labor_row.description, v_labor_row.hours, v_labor_row.rate,
        v_labor_row.hours * v_labor_row.rate, v_labor_row.is_taxable,
        v_labor_row.labor_code_id, NULL, v_line_order, v_budget.company_id
      );
      v_line_order := v_line_order + 1;

      v_subtotal := v_subtotal + (v_labor_row.hours * v_labor_row.rate);
      IF v_labor_row.is_taxable THEN
        v_taxable_subtotal := v_taxable_subtotal + (v_labor_row.hours * v_labor_row.rate);
      END IF;
      v_surchargeable_subtotal := v_surchargeable_subtotal + (v_labor_row.hours * v_labor_row.rate);
    END LOOP;

    FOR v_part_row IN
      SELECT
        p.part_number_display, p.description_display, p.quantity, p.unit_price,
        p.part_source, p.part_id, p.mercury_part_id, p.marine_wholesale_part_id,
        CASE p.part_source
          WHEN 'mercury' THEN true
          WHEN 'marine_wholesale' THEN true
          WHEN 'inventory' THEN COALESCE(inv.is_taxable, false)
          ELSE COALESCE(p.is_taxable, false)
        END AS is_taxable,
        CASE p.part_source
          WHEN 'inventory' THEN
            COALESCE(
              NULLIF(trim(p.part_number_display), ''),
              NULLIF(concat_ws(' - ', NULLIF(trim(inv.part_number), ''), NULLIF(trim(inv.name), '')), '')
            )
          WHEN 'mercury' THEN
            COALESCE(
              NULLIF(trim(p.part_number_display), ''),
              NULLIF(concat_ws(' - ', NULLIF(trim(mp.part_number), ''), NULLIF(trim(mp.description), '')), '')
            )
          WHEN 'marine_wholesale' THEN
            COALESCE(
              NULLIF(trim(p.part_number_display), ''),
              NULLIF(concat_ws(' - ', NULLIF(trim(mwp.sku), ''), NULLIF(trim(mwp.description), '')), '')
            )
          ELSE
            NULLIF(concat_ws(' - ', NULLIF(trim(p.part_number_display), ''), NULLIF(trim(p.description_display), '')), '')
        END AS description
      FROM estimate_package_parts p
      LEFT JOIN parts_inventory inv ON inv.id = p.part_id
      LEFT JOIN mercury_marine_parts mp ON mp.id = p.mercury_part_id
      LEFT JOIN marine_wholesale_parts mwp ON mwp.id = p.marine_wholesale_part_id
      WHERE p.package_id = v_item_row.source_id
      ORDER BY p.created_at, p.id
    LOOP
      INSERT INTO estimate_line_items (
        estimate_id, task_id, line_type, description, quantity, unit_price,
        total_price, is_taxable, labor_code_id, part_id, mercury_part_id,
        marine_wholesale_part_id, part_source, line_order, package_header, company_id
      ) VALUES (
        v_estimate_id, v_task_id, 'part',
        v_part_row.description, v_part_row.quantity, v_part_row.unit_price,
        v_part_row.quantity * v_part_row.unit_price, v_part_row.is_taxable,
        NULL,
        CASE WHEN v_part_row.part_source = 'inventory' THEN v_part_row.part_id ELSE NULL END,
        CASE WHEN v_part_row.part_source = 'mercury' THEN v_part_row.mercury_part_id ELSE NULL END,
        CASE WHEN v_part_row.part_source = 'marine_wholesale' THEN v_part_row.marine_wholesale_part_id ELSE NULL END,
        v_part_row.part_source,
        v_line_order, NULL, v_budget.company_id
      );
      v_line_order := v_line_order + 1;

      v_subtotal := v_subtotal + (v_part_row.quantity * v_part_row.unit_price);
      IF v_part_row.is_taxable THEN
        v_taxable_subtotal := v_taxable_subtotal + (v_part_row.quantity * v_part_row.unit_price);
      END IF;
      v_surchargeable_subtotal := v_surchargeable_subtotal + (v_part_row.quantity * v_part_row.unit_price);
    END LOOP;
  END LOOP;

  v_sales_tax_amount := v_taxable_subtotal * COALESCE(v_settings.sales_tax_rate, 0);
  v_shop_supplies_amount := v_subtotal * COALESCE(v_settings.shop_supplies_rate, 0);
  v_park_fees_amount := v_subtotal * COALESCE(v_settings.park_fees_rate, 0);

  v_calculated_surcharge := v_surchargeable_subtotal * COALESCE(v_settings.surcharge_rate, 0);
  IF v_settings.surcharge_cap IS NOT NULL AND v_calculated_surcharge > v_settings.surcharge_cap THEN
    v_surcharge_amount := v_settings.surcharge_cap;
  ELSE
    v_surcharge_amount := v_calculated_surcharge;
  END IF;

  v_total := v_subtotal + v_sales_tax_amount + v_shop_supplies_amount + v_park_fees_amount + v_surcharge_amount;

  UPDATE estimates SET
    subtotal = v_subtotal,
    sales_tax_amount = v_sales_tax_amount,
    shop_supplies_amount = v_shop_supplies_amount,
    park_fees_amount = v_park_fees_amount,
    surcharge_amount = v_surcharge_amount,
    total_amount = v_total
  WHERE id = v_estimate_id;

  UPDATE yacht_budgets SET
    estimate_id = v_estimate_id,
    estimate_created_at = now(),
    updated_at = now()
  WHERE id = p_budget_id;

  RETURN v_estimate_number;
END;
$$;

REVOKE EXECUTE ON FUNCTION public.send_budget_to_estimate(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_budget_to_estimate(uuid) TO authenticated;

WITH generated_part_lines AS (
  SELECT
    li.id AS line_item_id,
    t.id AS task_id,
    bi.source_id AS package_id,
    ROW_NUMBER() OVER (PARTITION BY t.id ORDER BY li.line_order) - 1 AS part_index
  FROM estimates e
  JOIN yacht_budgets b ON b.estimate_id = e.id
  JOIN estimate_tasks t ON t.estimate_id = e.id
  JOIN yacht_budget_items bi
    ON bi.budget_id = b.id
   AND bi.item_type = 'package'
   AND bi.name = t.task_name
  JOIN estimate_line_items li
    ON li.task_id = t.id
   AND li.line_type = 'part'
), package_parts AS (
  SELECT
    p.package_id,
    ROW_NUMBER() OVER (PARTITION BY p.package_id ORDER BY p.created_at, p.id) - 1 AS part_index,
    CASE p.part_source
      WHEN 'inventory' THEN
        COALESCE(
          NULLIF(trim(p.part_number_display), ''),
          NULLIF(concat_ws(' - ', NULLIF(trim(inv.part_number), ''), NULLIF(trim(inv.name), '')), '')
        )
      WHEN 'mercury' THEN
        COALESCE(
          NULLIF(trim(p.part_number_display), ''),
          NULLIF(concat_ws(' - ', NULLIF(trim(mp.part_number), ''), NULLIF(trim(mp.description), '')), '')
        )
      WHEN 'marine_wholesale' THEN
        COALESCE(
          NULLIF(trim(p.part_number_display), ''),
          NULLIF(concat_ws(' - ', NULLIF(trim(mwp.sku), ''), NULLIF(trim(mwp.description), '')), '')
        )
      ELSE
        NULLIF(concat_ws(' - ', NULLIF(trim(p.part_number_display), ''), NULLIF(trim(p.description_display), '')), '')
    END AS description
  FROM estimate_package_parts p
  LEFT JOIN parts_inventory inv ON inv.id = p.part_id
  LEFT JOIN mercury_marine_parts mp ON mp.id = p.mercury_part_id
  LEFT JOIN marine_wholesale_parts mwp ON mwp.id = p.marine_wholesale_part_id
  WHERE EXISTS (
    SELECT 1
    FROM yacht_budget_items bi
    JOIN yacht_budgets b ON b.id = bi.budget_id
    WHERE bi.item_type = 'package'
      AND bi.source_id = p.package_id
      AND b.estimate_id IS NOT NULL
  )
)
UPDATE estimate_line_items li
SET package_header = NULL,
    description = pp.description
FROM generated_part_lines gpl
JOIN package_parts pp
  ON pp.package_id = gpl.package_id
 AND pp.part_index = gpl.part_index
WHERE li.id = gpl.line_item_id;
