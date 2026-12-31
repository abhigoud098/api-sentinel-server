BEGIN;

ALTER TABLE "monitor"
  ADD CONSTRAINT "monitor_method_check"
    CHECK ("method" IN ('GET', 'HEAD')),
  ADD CONSTRAINT "monitor_interval_seconds_check"
    CHECK ("interval_seconds" BETWEEN 60 AND 86400),
  ADD CONSTRAINT "monitor_timeout_ms_check"
    CHECK ("timeout_ms" BETWEEN 1000 AND 10000),
  ADD CONSTRAINT "monitor_failure_threshold_check"
    CHECK ("failure_threshold" BETWEEN 1 AND 10),
  ADD CONSTRAINT "monitor_expected_status_min_check"
    CHECK ("expected_status_min" BETWEEN 100 AND 599),
  ADD CONSTRAINT "monitor_expected_status_max_check"
    CHECK ("expected_status_max" BETWEEN 100 AND 599),
  ADD CONSTRAINT "monitor_expected_status_range_check"
    CHECK ("expected_status_min" <= "expected_status_max"),
  ADD CONSTRAINT "monitor_consecutive_failures_check"
    CHECK ("consecutive_failures" >= 0);

ALTER TABLE "monitor_check"
  ADD CONSTRAINT "monitor_check_status_code_check"
    CHECK ("status_code" IS NULL OR "status_code" BETWEEN 100 AND 599),
  ADD CONSTRAINT "monitor_check_response_time_ms_check"
    CHECK ("response_time_ms" IS NULL OR "response_time_ms" >= 0);

ALTER TABLE "incident"
  ADD CONSTRAINT "incident_failure_count_check"
    CHECK ("failure_count" >= 0),
  ADD CONSTRAINT "incident_duration_seconds_check"
    CHECK ("duration_seconds" IS NULL OR "duration_seconds" >= 0),
  ADD CONSTRAINT "incident_resolution_time_check"
    CHECK ("resolved_at" IS NULL OR "resolved_at" >= "started_at");

-- Only open incidents participate. Resolved incidents retain their history.
CREATE UNIQUE INDEX "incident_one_open_per_monitor_idx"
  ON "incident" ("monitor_id")
  WHERE "status" = 'open';

COMMIT;
