-- Day programs belong to the child, not to a device.
--
-- They lived in each browser's local storage, so two parents who share a baby
-- each had their own day: one moved the afternoon nap, the other still got the
-- reminder for the old time. The programs are now one JSON list on the baby's
-- row — the same `AgeSchedule[]` the app keeps (`id`, `fromMonths`, `slots`).
--
-- `null` means nobody has saved a program for this child yet, which is not the
-- same as `[]` (somebody deleted them all, and the built-in day applies).
--
-- No new policy: "own or shared babies" (0004) already lets the owner and every
-- member of the baby's household read and update the row.

alter table public.babies add column if not exists day_programs jsonb;
