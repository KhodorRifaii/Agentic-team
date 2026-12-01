# Board

One row per task. Every agent reads this file at the start of its work and appends ONE row when it finishes or is told something that changes the work.

Rule for a role whose only write tool is Write: read this file, then write back the full content plus the new row. The file must never get shorter. A role with a shell appends with a single-line `printf >>`.

| id | owner | status | one-line result | date |
|---|---|---|---|---|
