-- Free for everyone: one per-minute limit to stop spam, no daily cap. per_day null = no daily cap.
alter table account.plan alter column per_day drop not null;
update account.plan set per_day = null;
update account.plan set description = 'Free. Rate limited to prevent abuse.' where name = 'free';
update account.plan set description = 'Higher rate limit for first-party apps.' where name = 'partner';
