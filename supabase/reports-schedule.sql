-- Run explicitly once after enabling Cron and pg_net and storing both Vault secrets.
select cron.schedule('donayte-reports','* * * * *',$job$
 select net.http_post(
 url := (select decrypted_secret from vault.decrypted_secrets where name='reports_url'),
 headers := jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='billing_secret')),
 body := '{}'::jsonb, timeout_milliseconds := 50000)
$job$);
