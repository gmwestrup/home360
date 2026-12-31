# Docker and Portainer

Run `docker compose up -d --build` from the project root after configuring `.env` from this folder's example. This builds the app from the included source. Docker Compose publishes port 8080 on loopback by default and stores PostgreSQL data in the `home360-postgres` named volume. The database port stays inside the Compose network.

In Portainer, choose **Stacks → Add stack → Web editor**, paste `portainer-stack.yml`, set the environment values and deploy. Use the log for the initial setup code unless you supplied `HOME360_SETUP_CODE`. Select a trusted bind address with `HOME360_BIND` if the browser runs on a different device. Use `HOME360_IMAGE_TAG` to select a published release. If the new image has not been published, use the source Compose stack above. Serve remote clients over HTTPS and set `HOME360_SECURE_COOKIE=true` after configuring HTTPS.

## Data backups

From the project folder, create a database dump (including account records, attachments and import metadata):

```console
docker compose exec db pg_dump -U home360 -d home360 -Fc -f /tmp/home360.dump
docker compose cp db:/tmp/home360.dump ./home360.dump
docker compose exec db rm -f /tmp/home360.dump
```

Restore to a fresh database volume after configuring the same stack, or back up the current volume first and use `pg_restore --clean --if-exists` to replace its tables. Stop the Home360 service while restoring.

```console
docker compose stop home360
docker compose cp ./home360.dump db:/tmp/home360.dump
docker compose exec db pg_restore -U home360 -d home360 --clean --if-exists --exit-on-error --single-transaction /tmp/home360.dump
docker compose exec db rm -f /tmp/home360.dump
docker compose start home360
```

Stopping the stack keeps the volume. Deleting the database volume removes its data.

