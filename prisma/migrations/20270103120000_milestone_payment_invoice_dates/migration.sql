-- Invoice dates on milestone payments: when it was invoiced, when payment
-- is due, and when it was paid. Nullable; the app stamps them from now on
-- (lib/milestones.ts paymentDatesForStatus).
ALTER TABLE "MilestonePayment"
  ADD COLUMN "invoicedAt" TIMESTAMP(3),
  ADD COLUMN "invoiceDueDate" TIMESTAMP(3),
  ADD COLUMN "paidAt" TIMESTAMP(3);

-- Fill in payments that are already Invoiced or Paid from the audit log's
-- invoice status changes (updateMilestonePayment writes one per edit; its
-- entityId is the payment's id, or the milestone's on the edit that created
-- the payment). Only changes after the last reset to Not Invoiced count.
-- Payments with no matching history keep null dates: unknown, not guessed.
WITH changes AS (
  SELECT mp."id" AS payment_id,
         a."diff" -> 'changes' ->> 'invoiceStatus' AS status,
         a."createdAt" AS at
  FROM "MilestonePayment" mp
  JOIN "AuditLog" a
    ON a."entityType" = 'MilestonePayment'
   AND a."entityId" IN (mp."id", mp."milestoneId")
  WHERE mp."invoiceStatus" IN ('Invoiced', 'Paid')
    AND a."diff" -> 'changes' ->> 'invoiceStatus' IN ('Not Invoiced', 'Invoiced', 'Paid')
),
resets AS (
  SELECT payment_id, MAX(at) FILTER (WHERE status = 'Not Invoiced') AS last_reset
  FROM changes
  GROUP BY payment_id
),
dates AS (
  SELECT c.payment_id,
         COALESCE(
           MAX(c.at) FILTER (WHERE c.status = 'Invoiced'),
           MIN(c.at) FILTER (WHERE c.status = 'Paid')
         ) AS invoiced,
         MAX(c.at) FILTER (WHERE c.status = 'Paid') AS paid
  FROM changes c
  JOIN resets r ON r.payment_id = c.payment_id
  WHERE c.at > COALESCE(r.last_reset, '-infinity'::timestamp)
  GROUP BY c.payment_id
)
UPDATE "MilestonePayment" mp
SET "invoicedAt" = date_trunc('day', d.invoiced),
    "invoiceDueDate" = date_trunc('day', d.invoiced) + INTERVAL '30 days',
    "paidAt" = CASE WHEN mp."invoiceStatus" = 'Paid' THEN date_trunc('day', d.paid) END
FROM dates d
WHERE mp."id" = d.payment_id
  AND d.invoiced IS NOT NULL;
