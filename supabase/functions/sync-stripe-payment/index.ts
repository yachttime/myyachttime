import { createClient } from 'npm:@supabase/supabase-js@2.57.4';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Client-Info, Apikey',
};

interface SyncRequest {
  invoice_id?: string;
  estimating_invoice_id?: string;
  repair_request_id?: string;
  workOrderId?: string;
  is_deposit?: boolean;
  type?: string;
}

function estimateAchFundsAvailableAt(createdTimestamp: number): string {
  const created = new Date(createdTimestamp * 1000);
  let businessDays = 5;
  const estimated = new Date(created);
  while (businessDays > 0) {
    estimated.setDate(estimated.getDate() + 1);
    const day = estimated.getDay();
    if (day !== 0 && day !== 6) businessDays--;
  }
  return estimated.toISOString();
}

async function fetchPaymentIntentDetails(stripeSecretKey: string, paymentIntentId: string): Promise<{ paymentMethod: string; fundsAvailableAt: string | null }> {
  try {
    const piResponse = await fetch(
      `https://api.stripe.com/v1/payment_intents/${paymentIntentId}?expand[]=charges.data.balance_transaction`,
      { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
    );
    if (piResponse.ok) {
      const piData = await piResponse.json();
      const pm = piData.charges?.data?.[0]?.payment_method_details?.type || 'card';
      const availableOn = piData.charges?.data?.[0]?.balance_transaction?.available_on;
      if (availableOn) {
        return { paymentMethod: pm, fundsAvailableAt: new Date(availableOn * 1000).toISOString() };
      }
      if (piData.status === "processing" || (piData.charges?.data?.[0]?.status === "pending")) {
        return { paymentMethod: pm, fundsAvailableAt: estimateAchFundsAvailableAt(piData.created) };
      }
      return { paymentMethod: pm, fundsAvailableAt: null };
    }
  } catch (err) { console.error('Error fetching payment intent:', err); }
  return { paymentMethod: 'card', fundsAvailableAt: null };
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, {
      status: 200,
      headers: corsHeaders,
    });
  }

  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const stripeSecretKey = Deno.env.get('STRIPE_SECRET_KEY');

    if (!stripeSecretKey) {
      throw new Error('Stripe secret key not configured');
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey);
    const body = await req.json();
    const { invoice_id, estimating_invoice_id, repair_request_id, workOrderId, is_deposit, type, payment_intent_id } = body as SyncRequest & { payment_intent_id?: string };

    // Handle manual payment intent sync (when we have the payment intent ID directly)
    if (payment_intent_id && (is_deposit || invoice_id || estimating_invoice_id)) {
      console.log('Manual sync with payment intent:', payment_intent_id);

      // Fetch payment intent from Stripe
      const piResponse = await fetch(
        `https://api.stripe.com/v1/payment_intents/${payment_intent_id}`,
        {
          headers: {
            'Authorization': `Bearer ${stripeSecretKey}`,
          },
        }
      );

      if (!piResponse.ok) {
        throw new Error('Failed to fetch payment intent from Stripe');
      }

      const paymentIntent = await piResponse.json();

      if (paymentIntent.status !== 'succeeded') {
        throw new Error(`Payment intent status is ${paymentIntent.status}, not succeeded`);
      }

      const paymentMethod = paymentIntent.charges?.data?.[0]?.payment_method_details?.type || 'card';

      // Update deposit
      if (is_deposit && repair_request_id) {
        const { data: repairRequest } = await supabase
          .from('repair_requests')
          .select('*, yachts(name)')
          .eq('id', repair_request_id)
          .single();

        if (!repairRequest) {
          throw new Error('Repair request not found');
        }

        await supabase
          .from('repair_requests')
          .update({
            deposit_payment_status: 'paid',
            deposit_paid_at: new Date().toISOString(),
            deposit_stripe_payment_intent_id: payment_intent_id,
            deposit_payment_method_type: paymentMethod,
            updated_at: new Date().toISOString(),
          })
          .eq('id', repair_request_id);

        await supabase.from('admin_notifications').insert({
          message: `Deposit payment received for ${repairRequest.title} - $${parseFloat(repairRequest.deposit_amount).toFixed(2)}`,
          yacht_id: repairRequest.yacht_id || null,
          reference_id: repair_request_id,
          created_at: new Date().toISOString(),
        });

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Deposit manually synced and marked as paid',
            payment_intent_id
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Update invoice
      if (invoice_id) {
        const { data: invoice } = await supabase
          .from('yacht_invoices')
          .select('*, repair_requests(is_retail_customer, customer_email, customer_name), yachts(name)')
          .eq('id', invoice_id)
          .single();

        if (!invoice) {
          throw new Error('Invoice not found');
        }

        await supabase
          .from('yacht_invoices')
          .update({
            payment_status: 'paid',
            paid_at: new Date().toISOString(),
            stripe_payment_intent_id: payment_intent_id,
            payment_method: paymentMethod,
            updated_at: new Date().toISOString(),
          })
          .eq('id', invoice_id);

        await supabase.from('admin_notifications').insert({
          message: `Payment received for ${invoice.repair_title || 'invoice'} - ${invoice.invoice_amount || '$0.00'}`,
          yacht_id: invoice.yacht_id || null,
          reference_id: invoice_id,
          created_at: new Date().toISOString(),
        });

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Invoice manually synced and marked as paid',
            payment_intent_id
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Update estimating invoice by payment intent ID
      if (estimating_invoice_id) {
        const { data: estInvoice } = await supabase
          .from('estimating_invoices')
          .select('id, payment_status, total_amount, deposit_applied, amount_paid')
          .eq('id', estimating_invoice_id)
          .single();

        if (!estInvoice) {
          throw new Error('Estimating invoice not found');
        }

        if (estInvoice.payment_status === 'paid') {
          return new Response(
            JSON.stringify({ success: true, message: 'Invoice already marked as paid' }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const amountFromStripe = (paymentIntent.amount_received || paymentIntent.amount || 0) / 100;
        const newAmountPaid = Math.max(amountFromStripe, estInvoice.amount_paid || 0);
        const balanceDue = Math.max(0, (estInvoice.total_amount || 0) - newAmountPaid);
        const paidAt = paymentIntent.created
          ? new Date(paymentIntent.created * 1000).toISOString()
          : new Date().toISOString();
        const paymentMethodType = paymentIntent.charges?.data?.[0]?.payment_method_details?.type || 'card';

        await supabase
          .from('estimating_invoices')
          .update({
            payment_status: balanceDue <= 0 ? 'paid' : 'partial',
            amount_paid: newAmountPaid,
            balance_due: balanceDue,
            final_payment_paid_at: paidAt,
            final_payment_method_type: paymentMethodType,
            final_payment_stripe_payment_intent_id: payment_intent_id,
            updated_at: new Date().toISOString(),
          })
          .eq('id', estimating_invoice_id);

        return new Response(
          JSON.stringify({
            success: true,
            message: balanceDue <= 0
              ? 'Estimating invoice synced and marked as paid'
              : `Estimating invoice updated — $${balanceDue.toFixed(2)} balance remaining`,
            payment_intent_id,
            amount_paid: newAmountPaid,
            balance_due: balanceDue,
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    // Handle work order deposit sync
    if (workOrderId && type === 'work_order_deposit') {
      const { data: workOrder, error: woFetchError } = await supabase
        .from('work_orders')
        .select('*, yachts(name)')
        .eq('id', workOrderId)
        .single();

      if (woFetchError || !workOrder) {
        throw new Error('Work order not found');
      }

      if (workOrder.deposit_payment_status === 'paid') {
        return new Response(
          JSON.stringify({ success: true, status: 'paid', message: 'Deposit already marked as paid' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const paymentLinkId = workOrder.deposit_stripe_checkout_session_id;
      if (!paymentLinkId) {
        return new Response(
          JSON.stringify({ success: false, message: 'No Stripe payment link ID found for this work order' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const sessionsResponse = await fetch(
        `https://api.stripe.com/v1/checkout/sessions?payment_link=${paymentLinkId}&limit=100`,
        { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
      );

      if (!sessionsResponse.ok) {
        throw new Error('Failed to fetch checkout sessions from Stripe');
      }

      const sessions = await sessionsResponse.json();
      console.log(`Found ${sessions.data.length} checkout sessions for work order payment link`);

      const paidSessions = sessions.data.filter((s: any) => s.payment_status === 'paid');
      console.log(`Found ${paidSessions.length} paid sessions`);

      if (paidSessions.length === 0) {
        return new Response(
          JSON.stringify({ success: true, status: 'pending', message: 'No completed payment found in Stripe yet' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      if (paidSessions.length > 1) {
        console.warn(`DUPLICATE PAYMENTS DETECTED: ${paidSessions.length} payments found for work order ${workOrderId}`);
      }

      const paidSession = paidSessions[0];
      const paymentIntentIdFromSession = paidSession.payment_intent;
      let paymentMethod = paidSession.payment_method_types?.[0] || 'card';

      if (paymentIntentIdFromSession) {
        try {
          const piResponse = await fetch(
            `https://api.stripe.com/v1/payment_intents/${paymentIntentIdFromSession}`,
            { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
          );
          if (piResponse.ok) {
            const piData = await piResponse.json();
            paymentMethod = piData.charges?.data?.[0]?.payment_method_details?.type || paymentMethod;
          }
        } catch (err) {
          console.error('Error fetching payment intent:', err);
        }
      }

      const { error: updateError } = await supabase
        .from('work_orders')
        .update({
          deposit_payment_status: 'paid',
          deposit_paid_at: new Date().toISOString(),
          deposit_stripe_payment_intent_id: paymentIntentIdFromSession || null,
          deposit_payment_method_type: paymentMethod,
          updated_at: new Date().toISOString(),
        })
        .eq('id', workOrderId);

      if (updateError) {
        throw updateError;
      }

      await supabase.from('admin_notifications').insert({
        message: `Work order deposit payment received - $${parseFloat(workOrder.deposit_amount).toFixed(2)}`,
        yacht_id: workOrder.yacht_id || null,
        reference_id: workOrderId,
        created_at: new Date().toISOString(),
      });

      return new Response(
        JSON.stringify({
          success: true,
          status: 'paid',
          message: 'Work order deposit synced and marked as paid',
          payment_intent_id: paymentIntentIdFromSession,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Handle deposit sync
    if (is_deposit && repair_request_id) {
      // Get the repair request
      const { data: repairRequest, error: fetchError } = await supabase
        .from('repair_requests')
        .select('*, yachts(name)')
        .eq('id', repair_request_id)
        .single();

      if (fetchError || !repairRequest) {
        throw new Error('Repair request not found');
      }

      // Check if already paid
      if (repairRequest.deposit_payment_status === 'paid') {
        return new Response(
          JSON.stringify({ success: true, message: 'Deposit already marked as paid' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // If we have a payment link ID, check its status
      if (repairRequest.deposit_stripe_checkout_session_id) {
        const paymentLinkId = repairRequest.deposit_stripe_checkout_session_id;
        console.log('Checking payment link:', paymentLinkId);

        // Check for successful payments via this link
        // We need to check checkout sessions created from this payment link
        const sessionsResponse = await fetch(
          `https://api.stripe.com/v1/checkout/sessions?payment_link=${paymentLinkId}&limit=100`,
          {
            headers: {
              'Authorization': `Bearer ${stripeSecretKey}`,
            },
          }
        );

        if (sessionsResponse.ok) {
          const sessions = await sessionsResponse.json();
          console.log(`Found ${sessions.data.length} checkout sessions for payment link`);

          // Find ALL paid sessions (in case of double payment)
          const paidSessions = sessions.data.filter((s: any) => s.payment_status === 'paid');
          // Also find sessions where payment is processing (ACH/bank transfers)
          const processingSessions = sessions.data.filter((s: any) =>
            s.payment_status === 'unpaid' && s.status === 'complete'
          );
          console.log(`Found ${paidSessions.length} paid sessions, ${processingSessions.length} processing sessions`);

          if (paidSessions.length > 0) {
            // Use the first paid session for updating the database
            const paidSession = paidSessions[0];
            const paymentIntentId = paidSession.payment_intent;
            let paymentMethod = paidSession.payment_method_types?.[0] || 'card';

            if (paidSessions.length > 1) {
              console.warn(`⚠️ DUPLICATE PAYMENTS DETECTED: ${paidSessions.length} payments found`);
            }

            if (paymentIntentId) {
              try {
                const piResponse = await fetch(
                  `https://api.stripe.com/v1/payment_intents/${paymentIntentId}`,
                  { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
                );
                if (piResponse.ok) {
                  const piData = await piResponse.json();
                  paymentMethod = piData.charges?.data?.[0]?.payment_method_details?.type || paymentMethod;
                }
              } catch (error) {
                console.error('Error fetching payment intent:', error);
              }
            }

            const { error: updateError } = await supabase
              .from('repair_requests')
              .update({
                deposit_payment_status: 'paid',
                deposit_paid_at: new Date().toISOString(),
                deposit_stripe_payment_intent_id: paymentIntentId || null,
                deposit_payment_method_type: paymentMethod,
                updated_at: new Date().toISOString(),
              })
              .eq('id', repair_request_id);

            if (updateError) throw updateError;

            await supabase.from('admin_notifications').insert({
              message: `Deposit payment received for ${repairRequest.title} - $${parseFloat(repairRequest.deposit_amount).toFixed(2)}`,
              yacht_id: repairRequest.yacht_id || null,
              reference_id: repair_request_id,
              created_at: new Date().toISOString(),
            });

            return new Response(
              JSON.stringify({ success: true, message: 'Deposit synced and marked as paid', payment_intent_id: paymentIntentId }),
              { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }

          // Payment is processing (e.g. ACH bank transfer submitted but not yet settled)
          if (processingSessions.length > 0) {
            const processingSession = processingSessions[0];
            const paymentIntentId = processingSession.payment_intent;

            let paymentMethod = processingSession.payment_method_types?.[0] || 'us_bank_account';
            if (paymentIntentId) {
              try {
                const piResponse = await fetch(
                  `https://api.stripe.com/v1/payment_intents/${paymentIntentId}`,
                  { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
                );
                if (piResponse.ok) {
                  const piData = await piResponse.json();
                  // If Stripe PI status is processing, confirm that
                  if (piData.status === 'processing') {
                    paymentMethod = piData.payment_method_types?.[0] || paymentMethod;
                  }
                }
              } catch (err) {
                console.error('Error fetching payment intent for processing check:', err);
              }
            }

            await supabase
              .from('repair_requests')
              .update({
                deposit_payment_status: 'processing',
                deposit_stripe_payment_intent_id: paymentIntentId || null,
                deposit_payment_method_type: paymentMethod,
                updated_at: new Date().toISOString(),
              })
              .eq('id', repair_request_id);

            return new Response(
              JSON.stringify({ success: true, status: 'processing', message: 'Payment is processing (bank transfer submitted, awaiting settlement)' }),
              { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }
        } else {
          console.error('Failed to fetch checkout sessions:', sessionsResponse.status, await sessionsResponse.text());
        }

        // Fallback: search recent payment intents by amount for this deposit
        console.log('No checkout sessions found via payment_link filter, trying payment intents search...');
        try {
          const amountInCents = Math.round(parseFloat(repairRequest.deposit_amount) * 100);
          const piSearchResponse = await fetch(
            `https://api.stripe.com/v1/payment_intents?limit=100`,
            { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
          );

          if (piSearchResponse.ok) {
            const piList = await piSearchResponse.json();
            const matchingPI = piList.data.find((pi: any) =>
              pi.status === 'succeeded' && pi.amount === amountInCents
            );

            if (matchingPI) {
              console.log('Found matching payment intent via fallback search:', matchingPI.id);
              const paymentMethod = matchingPI.charges?.data?.[0]?.payment_method_details?.type || 'card';
              const paidAt = matchingPI.created ? new Date(matchingPI.created * 1000).toISOString() : new Date().toISOString();

              await supabase
                .from('repair_requests')
                .update({
                  deposit_payment_status: 'paid',
                  deposit_paid_at: paidAt,
                  deposit_stripe_payment_intent_id: matchingPI.id,
                  deposit_payment_method_type: paymentMethod,
                  updated_at: new Date().toISOString(),
                })
                .eq('id', repair_request_id);

              await supabase.from('admin_notifications').insert({
                message: `Deposit payment received for ${repairRequest.title} - $${parseFloat(repairRequest.deposit_amount).toFixed(2)}`,
                yacht_id: repairRequest.yacht_id || null,
                reference_id: repair_request_id,
                created_at: new Date().toISOString(),
              });

              return new Response(
                JSON.stringify({ success: true, message: 'Deposit synced and marked as paid (matched by amount)', payment_intent_id: matchingPI.id }),
                { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
              );
            }
          }
        } catch (fallbackErr) {
          console.error('Fallback payment intent search failed:', fallbackErr);
        }

        return new Response(
          JSON.stringify({ success: false, message: 'No paid checkout session found for this deposit link. Please use "Sync with Payment Intent ID" if you have the Stripe payment intent ID.' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      return new Response(
        JSON.stringify({ success: false, message: 'No Stripe payment link ID found' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Handle estimating invoice sync
    if (estimating_invoice_id) {
      const { data: estInvoice, error: estFetchError } = await supabase
        .from('estimating_invoices')
        .select('*, yachts(name), work_orders(work_order_number)')
        .eq('id', estimating_invoice_id)
        .single();

      if (estFetchError || !estInvoice) {
        throw new Error('Estimating invoice not found');
      }

      if (estInvoice.payment_status === 'paid') {
        return new Response(
          JSON.stringify({ success: true, message: 'Invoice already marked as paid' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const paymentLinkId = estInvoice.final_payment_stripe_checkout_session_id;
      if (!paymentLinkId) {
        return new Response(
          JSON.stringify({ success: false, message: 'No Stripe payment link ID found for this invoice' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const sessionsResponse = await fetch(
        `https://api.stripe.com/v1/checkout/sessions?payment_link=${paymentLinkId}&limit=100`,
        { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
      );

      if (!sessionsResponse.ok) {
        throw new Error('Failed to fetch checkout sessions from Stripe');
      }

      const sessions = await sessionsResponse.json();
      let paidSessions = sessions.data.filter((s: any) => s.payment_status === 'paid');
      let processingSessions = sessions.data.filter((s: any) =>
        s.payment_status === 'unpaid' && s.status === 'complete'
      );

      // Fallback: if the invoice's current payment link has no sessions, the payment may
      // have gone through an earlier link that was later regenerated. Search recent
      // checkout sessions for the invoice_id metadata that create-estimating-invoice-payment
      // stamps on every session, and use whichever session actually carries the payment.
      if (paidSessions.length === 0 && processingSessions.length === 0) {
        const createdAfter = Math.floor(Date.now() / 1000) - 60 * 60 * 24 * 90;
        const metadataSessions: any[] = [];
        let startingAfter: string | undefined;
        for (let page = 0; page < 5; page++) {
          const listParams = new URLSearchParams({ limit: '100', 'created[gt]': String(createdAfter) });
          if (startingAfter) listParams.set('starting_after', startingAfter);
          const listResponse = await fetch(
            `https://api.stripe.com/v1/checkout/sessions?${listParams.toString()}`,
            { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
          );
          if (!listResponse.ok) break;
          const listData = await listResponse.json();
          for (const s of listData.data) {
            if (s.metadata?.invoice_id === estimating_invoice_id) metadataSessions.push(s);
          }
          if (!listData.has_more || listData.data.length === 0) break;
          startingAfter = listData.data[listData.data.length - 1].id;
        }
        paidSessions = metadataSessions.filter((s: any) => s.payment_status === 'paid');
        processingSessions = metadataSessions.filter((s: any) =>
          s.payment_status === 'unpaid' && s.status === 'complete'
        );
      }

      if (paidSessions.length === 0 && processingSessions.length === 0) {
        return new Response(
          JSON.stringify({ success: false, message: 'No completed payment found in Stripe yet' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      // Handle processing (ACH pending settlement)
      if (paidSessions.length === 0 && processingSessions.length > 0) {
        const processingSession = processingSessions[0];
        const paymentIntentId = processingSession.payment_intent;
        let fundsAvailableAt: string | null = null;
        if (paymentIntentId) {
          const piDetails = await fetchPaymentIntentDetails(stripeSecretKey, paymentIntentId);
          fundsAvailableAt = piDetails.fundsAvailableAt;
        }
        await supabase
          .from('estimating_invoices')
          .update({
            payment_status: 'processing',
            stripe_payment_intent_id: paymentIntentId || null,
            stripe_funds_available_at: fundsAvailableAt,
            updated_at: new Date().toISOString(),
          })
          .eq('id', estimating_invoice_id);

        return new Response(
          JSON.stringify({ success: true, status: 'processing', message: 'Payment is processing (bank transfer submitted, awaiting settlement)' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const paidSession = paidSessions[0];
      const paymentIntentId = paidSession.payment_intent;
      let paymentMethod = paidSession.payment_method_types?.[0] || 'card';

      if (paymentIntentId) {
        try {
          const piResponse = await fetch(
            `https://api.stripe.com/v1/payment_intents/${paymentIntentId}`,
            { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
          );
          if (piResponse.ok) {
            const piData = await piResponse.json();
            paymentMethod = piData.charges?.data?.[0]?.payment_method_details?.type || paymentMethod;
          }
        } catch (err) {
          console.error('Error fetching payment intent:', err);
        }
      }

      const totalPaid = paidSessions.reduce((sum: number, s: any) => sum + (s.amount_total || 0), 0) / 100;
      const newAmountPaid = (estInvoice.amount_paid || 0) + totalPaid;
      const balanceDue = Math.max(0, (estInvoice.total_amount || 0) - newAmountPaid);
      const newStatus = balanceDue <= 0 ? 'paid' : 'partial';

      await supabase
        .from('estimating_invoices')
        .update({
          payment_status: newStatus,
          amount_paid: newAmountPaid,
          balance_due: balanceDue,
          paid_at: newStatus === 'paid' ? new Date().toISOString() : null,
          stripe_payment_intent_id: paymentIntentId || null,
          updated_at: new Date().toISOString(),
        })
        .eq('id', estimating_invoice_id);

      await supabase.from('admin_notifications').insert({
        message: `Payment received for Invoice ${estInvoice.invoice_number} - $${totalPaid.toFixed(2)}`,
        yacht_id: estInvoice.yacht_id || null,
        reference_id: estimating_invoice_id,
        created_at: new Date().toISOString(),
      });

      // Send payment confirmation email if we have a recipient
      const recipientEmail = estInvoice.final_payment_email_recipient || estInvoice.customer_email;
      if (recipientEmail && newStatus === 'paid') {
        try {
          const resendApiKey = Deno.env.get('RESEND_API_KEY');
          if (resendApiKey) {
            const additionalRecipients = estInvoice.final_payment_email_all_recipients
              ? estInvoice.final_payment_email_all_recipients
                  .filter((e: string) => e !== recipientEmail)
                  .map((e: string) => ({ email: e }))
              : [];

            const emailFnUrl = `${supabaseUrl}/functions/v1/send-estimating-invoice-payment-email`;
            await fetch(emailFnUrl, {
              method: 'POST',
              headers: {
                'Authorization': `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                invoiceId: estimating_invoice_id,
                recipientEmail,
                recipientName: estInvoice.customer_name || 'Valued Customer',
                additionalRecipients,
              }),
            });
          }
        } catch (emailErr) {
          console.error('Error sending payment confirmation email:', emailErr);
        }
      }

      return new Response(
        JSON.stringify({
          success: true,
          message: `Invoice synced and marked as ${newStatus}`,
          payment_intent_id: paymentIntentId,
        }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // Handle invoice sync
    if (!invoice_id) {
      throw new Error('invoice_id or repair_request_id is required');
    }

    // Get the invoice
    const { data: invoice, error: fetchError } = await supabase
      .from('yacht_invoices')
      .select('*, repair_requests(is_retail_customer, customer_email, customer_name), yachts(name)')
      .eq('id', invoice_id)
      .single();

    if (fetchError || !invoice) {
      throw new Error('Invoice not found');
    }

    // Check if already paid
    if (invoice.payment_status === 'paid') {
      return new Response(
        JSON.stringify({ success: true, message: 'Invoice already marked as paid' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // If we have a checkout session ID, check its status
    if (invoice.stripe_checkout_session_id) {
      const checkoutId = invoice.stripe_checkout_session_id;
      const isPaymentLink = checkoutId.startsWith('plink_');

      let session: any = null;

      if (isPaymentLink) {
        // It's a payment link — search checkout sessions created from this link
        const sessionsResponse = await fetch(
          `https://api.stripe.com/v1/checkout/sessions?payment_link=${checkoutId}&limit=100`,
          { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
        );
        if (!sessionsResponse.ok) {
          throw new Error('Failed to fetch checkout sessions from Stripe');
        }
        const sessionsData = await sessionsResponse.json();
        const paidSession = sessionsData.data.find((s: any) => s.payment_status === 'paid');
        const processingSession = sessionsData.data.find((s: any) =>
          s.payment_status === 'unpaid' && s.status === 'complete'
        );
        session = paidSession || processingSession || null;

        if (!session) {
          return new Response(
            JSON.stringify({ success: false, message: 'No completed payment found in Stripe yet' }),
            { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
      } else {
        // It's a direct checkout session ID
        const sessionResponse = await fetch(
          `https://api.stripe.com/v1/checkout/sessions/${checkoutId}`,
          { headers: { 'Authorization': `Bearer ${stripeSecretKey}` } }
        );
        if (!sessionResponse.ok) {
          throw new Error('Failed to fetch Stripe session');
        }
        session = await sessionResponse.json();
      }

      // Check if session is paid
      if (session.payment_status === 'paid') {
        const paymentIntentId = session.payment_intent;
        let paymentMethod = session.payment_method_types?.[0] || 'card';

        // Fetch payment intent details for more info
        if (paymentIntentId) {
          try {
            const piResponse = await fetch(
              `https://api.stripe.com/v1/payment_intents/${paymentIntentId}`,
              {
                headers: {
                  'Authorization': `Bearer ${stripeSecretKey}`,
                },
              }
            );
            if (piResponse.ok) {
              const piData = await piResponse.json();
              paymentMethod = piData.charges?.data?.[0]?.payment_method_details?.type || paymentMethod;
            }
          } catch (error) {
            console.error('Error fetching payment intent:', error);
          }
        }

        // Update invoice as paid
        const { error: updateError } = await supabase
          .from('yacht_invoices')
          .update({
            payment_status: 'paid',
            paid_at: new Date().toISOString(),
            stripe_payment_intent_id: paymentIntentId || null,
            payment_method: paymentMethod,
            updated_at: new Date().toISOString(),
          })
          .eq('id', invoice_id);

        if (updateError) {
          throw updateError;
        }

        // Create notification for staff
        await supabase.from('admin_notifications').insert({
          message: `Payment received for ${invoice.repair_title || 'invoice'} - ${invoice.invoice_amount || '$0.00'}`,
          yacht_id: invoice.yacht_id || null,
          reference_id: invoice_id,
          created_at: new Date().toISOString(),
        });

        // Send payment confirmation email
        const repairRequest = invoice.repair_requests;
        const customerEmail = repairRequest?.customer_email || invoice.payment_email_recipient;
        const customerName = repairRequest?.customer_name || 'Valued Customer';
        const yachtName = invoice.yachts?.name || 'My Yacht Time';

        if (customerEmail) {
          try {
            const resendApiKey = Deno.env.get('RESEND_API_KEY');
            if (resendApiKey) {
              const emailResponse = await fetch('https://api.resend.com/emails', {
                method: 'POST',
                headers: {
                  'Authorization': `Bearer ${resendApiKey}`,
                  'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                  from: 'My Yacht Time <notifications@myyachttime.com>',
                  to: [customerEmail],
                  subject: `Payment Confirmed - ${invoice.repair_title}`,
                  html: `
                    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
                      <h2 style="color: #059669;">Payment Confirmed</h2>
                      <p>Dear ${customerName},</p>
                      <p>Thank you! Your payment has been successfully processed.</p>

                      <div style="background-color: #f3f4f6; padding: 20px; border-radius: 8px; margin: 20px 0;">
                        <h3 style="margin-top: 0;">Payment Details</h3>
                        <p><strong>Service:</strong> ${invoice.repair_title || 'Service'}</p>
                        <p><strong>Amount Paid:</strong> ${invoice.invoice_amount || '$0.00'}</p>
                        <p><strong>Yacht:</strong> ${yachtName}</p>
                        <p><strong>Payment Method:</strong> ${paymentMethod === 'us_bank_account' ? 'ACH Bank Transfer' : 'Credit/Debit Card'}</p>
                      </div>

                      <p>A receipt has been sent to your email from Stripe.</p>
                      <p>If you have any questions, please don't hesitate to contact us.</p>

                      <p>Best regards,<br>My Yacht Time Team</p>
                    </div>
                  `,
                  tags: [
                    { name: 'category', value: 'payment_confirmation' },
                    { name: 'invoice_id', value: invoice_id },
                  ],
                }),
              });

              if (emailResponse.ok) {
                const emailData = await emailResponse.json();
                await supabase
                  .from('yacht_invoices')
                  .update({
                    payment_confirmation_email_sent_at: new Date().toISOString(),
                    payment_confirmation_resend_id: emailData.id,
                  })
                  .eq('id', invoice_id);
              }
            }
          } catch (emailError) {
            console.error('Error sending payment confirmation email:', emailError);
          }
        }

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Invoice synced and marked as paid',
            payment_intent_id: paymentIntentId
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      } else if (session.status === 'complete' && session.payment_status === 'unpaid') {
        // ACH / bank transfer submitted but not yet settled
        const paymentIntentId = session.payment_intent;
        let fundsAvailableAt: string | null = null;
        if (paymentIntentId) {
          const piDetails = await fetchPaymentIntentDetails(stripeSecretKey, paymentIntentId);
          fundsAvailableAt = piDetails.fundsAvailableAt;
        }
        await supabase
          .from('yacht_invoices')
          .update({
            payment_status: 'processing',
            stripe_payment_intent_id: paymentIntentId || null,
            stripe_funds_available_at: fundsAvailableAt,
            updated_at: new Date().toISOString(),
          })
          .eq('id', invoice_id);

        return new Response(
          JSON.stringify({ success: true, status: 'processing', message: 'Payment is processing (bank transfer submitted, awaiting settlement)' }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      } else {
        return new Response(
          JSON.stringify({
            success: false,
            message: `Stripe session status: ${session.payment_status}`,
            session_status: session.status
          }),
          { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
    }

    return new Response(
      JSON.stringify({ success: false, message: 'No Stripe session ID found' }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Sync error:', error);
    return new Response(
      JSON.stringify({
        success: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      }),
      {
        status: 400,
        headers: {
          ...corsHeaders,
          'Content-Type': 'application/json',
        },
      }
    );
  }
});
