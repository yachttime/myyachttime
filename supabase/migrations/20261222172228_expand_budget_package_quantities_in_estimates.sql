/*
# Expand repeated budget packages into estimate tasks

1. Plain-English explanation
- A package selected twice in a yacht budget now appears twice in the generated estimate.
- Each copy receives its own task, package header, labor lines, and part lines.
- Package quantities are validated server-side so invalid or extreme values cannot create runaway estimates.

2. Modified function
- Updates `send_budget_to_estimate(p_budget_id uuid)` to expand every package according to its stored quantity.
- Keeps the existing approval, company, one-time-send, pricing, tax, surcharge, and estimate-link checks.

3. Existing data repair
- Adds missing repeated package copies to estimates already created from yacht budgets.
- Recalculates totals after adding the missing work.
- The repair is idempotent and does not delete or recreate existing tasks or estimates.

4. Security
- Keeps the function `SECURITY DEFINER` with a fixed `public` search path.
- Keeps execution restricted to authenticated users.
- Quantity limits are enforced inside the database function.

5. Important notes
- Off-season estimate items attached to a budget are not copied into the generated estimate.
- Existing manually added estimate tasks are preserved.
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
  v_copy_index int;
  v_package_quantity int;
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
    v_package_quantity := COALESCE(v_item_row.quantity, 1);
    IF v_package_quantity < 1 OR v_package_quantity > 100 THEN
      RAISE EXCEPTION 'Invalid package quantity';
    END IF;

    FOR v_copy_index IN 1..v_package_quantity LOOP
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

DO $$
DECLARE
  v_budget record;
  v_item record;
  v_existing_task_count int;
  v_copy_index int;
  v_task_id uuid;
  v_line_order int;
  v_labor record;
  v_part record;
  v_subtotal numeric;
  v_taxable_subtotal numeric;
  v_surchargeable_subtotal numeric;
  v_sales_tax_amount numeric;
  v_shop_supplies_amount numeric;
  v_park_fees_amount numeric;
  v_calculated_surcharge numeric;
  v_surcharge_cap numeric;
  v_surcharge_amount numeric;
  v_total numeric;
BEGIN
  FOR v_budget IN
    SELECT b.id AS budget_id, b.estimate_id
    FROM yacht_budgets b
    JOIN estimates e ON e.id = b.estimate_id
    WHERE e.work_title ILIKE '% Budget Work'
  LOOP
    FOR v_item IN
      SELECT source_id, name, quantity
      FROM yacht_budget_items
      WHERE budget_id = v_budget.budget_id
        AND item_type = 'package'
        AND quantity > 1
      ORDER BY created_at, id
    LOOP
      SELECT COUNT(*) INTO v_existing_task_count
      FROM estimate_tasks
      WHERE estimate_id = v_budget.estimate_id
        AND task_name = v_item.name;

      IF v_existing_task_count = 0 THEN
        CONTINUE;
      END IF;

      v_copy_index := v_existing_task_count + 1;
      WHILE v_copy_index <= v_item.quantity LOOP
        INSERT INTO estimate_tasks (
          estimate_id, task_name, task_overview, task_order,
          apply_surcharge, company_id
        )
        SELECT
          v_budget.estimate_id,
          v_item.name,
          'From approved budget',
          COALESCE(MAX(task_order), -1) + 1,
          true,
          (SELECT company_id FROM estimates WHERE id = v_budget.estimate_id)
        FROM estimate_tasks t
        WHERE t.estimate_id = v_budget.estimate_id
        RETURNING id INTO v_task_id;

        v_line_order := 0;

        INSERT INTO estimate_line_items (
          estimate_id, task_id, line_type, description, quantity, unit_price,
          total_price, is_taxable, line_order, work_details, package_header, company_id
        )
        SELECT
          v_budget.estimate_id, v_task_id, 'labor', '', 0, 0, 0, false,
          v_line_order, ep.description, v_item.name,
          (SELECT company_id FROM estimates WHERE id = v_budget.estimate_id)
        FROM estimate_packages ep
        WHERE ep.id = v_item.source_id;
        v_line_order := v_line_order + 1;

        FOR v_labor IN
          SELECT l.description, l.hours, l.rate, l.labor_code_id,
                 COALESCE(lc.is_taxable, false) AS is_taxable
          FROM estimate_package_labor l
          LEFT JOIN labor_codes lc ON lc.id = l.labor_code_id
          WHERE l.package_id = v_item.source_id
        LOOP
          INSERT INTO estimate_line_items (
            estimate_id, task_id, line_type, description, quantity, unit_price,
            total_price, is_taxable, labor_code_id, line_order, company_id
          )
          VALUES (
            v_budget.estimate_id, v_task_id, 'labor', v_labor.description,
            v_labor.hours, v_labor.rate, v_labor.hours * v_labor.rate,
            v_labor.is_taxable, v_labor.labor_code_id, v_line_order,
            (SELECT company_id FROM estimates WHERE id = v_budget.estimate_id)
          );
          v_line_order := v_line_order + 1;
        END LOOP;

        FOR v_part IN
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
              WHEN 'inventory' THEN COALESCE(NULLIF(trim(p.part_number_display), ''), NULLIF(concat_ws(' - ', NULLIF(trim(inv.part_number), ''), NULLIF(trim(inv.name), '')), ''))
              WHEN 'mercury' THEN COALESCE(NULLIF(trim(p.part_number_display), ''), NULLIF(concat_ws(' - ', NULLIF(trim(mp.part_number), ''), NULLIF(trim(mp.description), '')), ''))
              WHEN 'marine_wholesale' THEN COALESCE(NULLIF(trim(p.part_number_display), ''), NULLIF(concat_ws(' - ', NULLIF(trim(mwp.sku), ''), NULLIF(trim(mwp.description), '')), ''))
              ELSE NULLIF(concat_ws(' - ', NULLIF(trim(p.part_number_display), ''), NULLIF(trim(p.description_display), '')), '')
            END AS description
          FROM estimate_package_parts p
          LEFT JOIN parts_inventory inv ON inv.id = p.part_id
          LEFT JOIN mercury_marine_parts mp ON mp.id = p.mercury_part_id
          LEFT JOIN marine_wholesale_parts mwp ON mwp.id = p.marine_wholesale_part_id
          WHERE p.package_id = v_item.source_id
          ORDER BY p.created_at, p.id
        LOOP
          INSERT INTO estimate_line_items (
            estimate_id, task_id, line_type, description, quantity, unit_price,
            total_price, is_taxable, part_id, mercury_part_id,
            marine_wholesale_part_id, part_source, line_order, company_id
          )
          VALUES (
            v_budget.estimate_id, v_task_id, 'part', v_part.description,
            v_part.quantity, v_part.unit_price, v_part.quantity * v_part.unit_price,
            v_part.is_taxable,
            CASE WHEN v_part.part_source = 'inventory' THEN v_part.part_id ELSE NULL END,
            CASE WHEN v_part.part_source = 'mercury' THEN v_part.mercury_part_id ELSE NULL END,
            CASE WHEN v_part.part_source = 'marine_wholesale' THEN v_part.marine_wholesale_part_id ELSE NULL END,
            v_part.part_source, v_line_order,
            (SELECT company_id FROM estimates WHERE id = v_budget.estimate_id)
          );
          v_line_order := v_line_order + 1;
        END LOOP;

        v_copy_index := v_copy_index + 1;
      END LOOP;
    END LOOP;

    SELECT
      COALESCE(SUM(li.total_price) FILTER (WHERE li.line_type IN ('labor', 'part')), 0),
      COALESCE(SUM(li.total_price) FILTER (WHERE li.line_type IN ('labor', 'part') AND li.is_taxable), 0)
    INTO v_subtotal, v_taxable_subtotal
    FROM estimate_line_items li
    JOIN estimate_tasks t ON t.id = li.task_id
    WHERE t.estimate_id = v_budget.estimate_id;

    v_surchargeable_subtotal := v_subtotal;

    SELECT
      e.sales_tax_rate,
      e.shop_supplies_rate,
      e.park_fees_rate,
      e.surcharge_rate,
      e.surcharge_cap
    INTO v_sales_tax_amount, v_shop_supplies_amount, v_park_fees_amount, v_calculated_surcharge, v_surcharge_cap
    FROM estimates e
    WHERE e.id = v_budget.estimate_id;

    v_sales_tax_amount := v_taxable_subtotal * COALESCE(v_sales_tax_amount, 0);
    v_shop_supplies_amount := v_subtotal * COALESCE(v_shop_supplies_amount, 0);
    v_park_fees_amount := v_subtotal * COALESCE(v_park_fees_amount, 0);
    v_calculated_surcharge := v_surchargeable_subtotal * COALESCE(v_calculated_surcharge, 0);

    IF v_surcharge_cap IS NOT NULL AND v_calculated_surcharge > v_surcharge_cap THEN
      v_surcharge_amount := v_surcharge_cap;
    ELSE
      v_surcharge_amount := v_calculated_surcharge;
    END IF;

    v_total := v_subtotal + v_sales_tax_amount + v_shop_supplies_amount + v_park_fees_amount + v_surcharge_amount;

    UPDATE estimates
    SET subtotal = v_subtotal,
        sales_tax_amount = v_sales_tax_amount,
        shop_supplies_amount = v_shop_supplies_amount,
        park_fees_amount = v_park_fees_amount,
        surcharge_amount = v_surcharge_amount,
        total_amount = v_total
    WHERE id = v_budget.estimate_id;
  END LOOP;
END;
$$;
