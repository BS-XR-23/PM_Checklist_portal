-- Presales data fixes (roadmap P1.2): a history row for every stage, outcome
-- or hold change, when a deal closed, and why a lost deal was lost.

CREATE TYPE "PresalesLostReason" AS ENUM ('PRICE', 'TIMELINE', 'COMPETITOR', 'SCOPE', 'NO_DECISION', 'OTHER');

CREATE TYPE "PresalesChangeSource" AS ENUM ('APP', 'BACKFILL');

ALTER TABLE "PresalesProject" ADD COLUMN     "closedAt" TIMESTAMP(3),
ADD COLUMN     "lostReasonCategory" "PresalesLostReason";

CREATE TABLE "PresalesStageChange" (
    "id" TEXT NOT NULL,
    "presalesProjectId" TEXT NOT NULL,
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "changedById" TEXT,
    "fromStage" "PresalesStage",
    "toStage" "PresalesStage" NOT NULL,
    "fromOutcome" "PresalesOutcome",
    "toOutcome" "PresalesOutcome" NOT NULL,
    "fromOnHold" BOOLEAN,
    "toOnHold" BOOLEAN NOT NULL,
    "source" "PresalesChangeSource" NOT NULL DEFAULT 'APP',

    CONSTRAINT "PresalesStageChange_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "PresalesStageChange_presalesProjectId_at_idx" ON "PresalesStageChange"("presalesProjectId", "at");

CREATE INDEX "PresalesStageChange_at_idx" ON "PresalesStageChange"("at");

ALTER TABLE "PresalesStageChange" ADD CONSTRAINT "PresalesStageChange_presalesProjectId_fkey" FOREIGN KEY ("presalesProjectId") REFERENCES "PresalesProject"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PresalesStageChange" ADD CONSTRAINT "PresalesStageChange_changedById_fkey" FOREIGN KEY ("changedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Same lockdown as every other table (migration 20261027120000).
ALTER TABLE "PresalesStageChange" ENABLE ROW LEVEL SECURITY;

-- Backfill from the audit log, which goes back only as far as it does.
-- Per deal: a "created" row, then a row for each audited change, replayed in
-- order. Edits store { before, changes } in the diff; Won / Lost / Reopened
-- store only a summary, so those are matched on its fixed wording.
DO $$
DECLARE
  d RECORD;
  e RECORD;
  first_before jsonb;
  cur_stage "PresalesStage";
  cur_outcome "PresalesOutcome";
  cur_hold boolean;
  n_stage "PresalesStage";
  n_outcome "PresalesOutcome";
  n_hold boolean;
  closed timestamp(3);
  deals int := 0;
  changes int := 0;
  unmatched int := 0;
  no_close int := 0;
BEGIN
  FOR d IN SELECT p.*, w."createdAt" AS "wonAt" FROM "PresalesProject" p LEFT JOIN "Project" w ON w.id = p."wonProjectId" ORDER BY p."createdAt" LOOP
    deals := deals + 1;

    -- The state it was created in: the "before" of its first audited edit
    -- (nothing before that edit changed stage or hold), else today's state.
    -- Every deal starts OPEN.
    SELECT a.diff -> 'before' INTO first_before
    FROM "AuditLog" a
    WHERE a."entityType" = 'PresalesProject' AND a."entityId" = d.id AND a.action = 'update'
      AND jsonb_typeof(a.diff -> 'before') = 'object'
    ORDER BY a."createdAt", a.id
    LIMIT 1;

    IF first_before IS NULL THEN
      cur_stage := d.stage;
      cur_hold := d."onHold";
    ELSE
      cur_stage := COALESCE((first_before ->> 'stage')::"PresalesStage", d.stage);
      cur_hold := CASE WHEN jsonb_typeof(first_before -> 'onHold') = 'boolean' THEN (first_before ->> 'onHold')::boolean ELSE false END;
    END IF;
    cur_outcome := 'OPEN';

    INSERT INTO "PresalesStageChange" (id, "presalesProjectId", at, "changedById", "toStage", "toOutcome", "toOnHold", source)
    VALUES (gen_random_uuid()::text, d.id, d."createdAt", d."createdById", cur_stage, cur_outcome, cur_hold, 'BACKFILL');

    closed := NULL;
    FOR e IN
      SELECT a.* FROM "AuditLog" a
      WHERE a."entityType" = 'PresalesProject' AND a."entityId" = d.id AND a.action = 'update'
      ORDER BY a."createdAt", a.id
    LOOP
      n_stage := cur_stage;
      n_outcome := cur_outcome;
      n_hold := cur_hold;
      IF e.summary LIKE 'Marked presales opportunity "%" as Won' THEN
        n_outcome := 'WON';
      ELSIF e.summary LIKE 'Marked presales opportunity "%" as Lost' THEN
        n_outcome := 'LOST';
      ELSIF e.summary LIKE 'Reopened presales opportunity "%"' THEN
        n_outcome := 'OPEN';
      ELSIF jsonb_typeof(e.diff -> 'changes') = 'object' THEN
        IF jsonb_typeof(e.diff -> 'changes' -> 'stage') = 'string' THEN
          n_stage := (e.diff -> 'changes' ->> 'stage')::"PresalesStage";
        END IF;
        IF jsonb_typeof(e.diff -> 'changes' -> 'onHold') = 'boolean' THEN
          n_hold := (e.diff -> 'changes' ->> 'onHold')::boolean;
        END IF;
      END IF;

      IF (n_stage, n_outcome, n_hold) IS DISTINCT FROM (cur_stage, cur_outcome, cur_hold) THEN
        INSERT INTO "PresalesStageChange" (id, "presalesProjectId", at, "changedById", "fromStage", "toStage", "fromOutcome", "toOutcome", "fromOnHold", "toOnHold", source)
        VALUES (gen_random_uuid()::text, d.id, e."createdAt", e."actorId", cur_stage, n_stage, cur_outcome, n_outcome, cur_hold, n_hold, 'BACKFILL');
        changes := changes + 1;
        IF n_outcome IS DISTINCT FROM cur_outcome THEN
          closed := CASE WHEN n_outcome = 'OPEN' THEN NULL ELSE e."createdAt" END;
        END IF;
        cur_stage := n_stage;
        cur_outcome := n_outcome;
        cur_hold := n_hold;
      END IF;
    END LOOP;

    IF (cur_stage, cur_outcome, cur_hold) IS DISTINCT FROM (d.stage, d.outcome, d."onHold") THEN
      unmatched := unmatched + 1;
    END IF;

    -- When it closed: the audited Won / Lost, else (Won only) the moment its
    -- project was created, which happens in the same step.
    IF d.outcome <> 'OPEN' THEN
      IF cur_outcome <> d.outcome THEN
        closed := NULL;
      END IF;
      closed := COALESCE(closed, CASE WHEN d.outcome = 'WON' THEN d."wonAt" END);
      IF closed IS NULL THEN
        no_close := no_close + 1;
      ELSE
        UPDATE "PresalesProject" SET "closedAt" = closed WHERE id = d.id;
      END IF;
    END IF;
  END LOOP;

  RAISE NOTICE 'Presales history: % deals, % changes rebuilt from the audit log; % deals whose audit trail does not end at their current state; % closed deals with no known close date.',
    deals, changes, unmatched, no_close;
END $$;
