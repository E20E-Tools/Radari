# Cloud deployments (AWS, Azure, Google Cloud)

Ready-made templates that create **everything** Tech Radar needs on each cloud: the site, a managed
PostgreSQL 17, storage for uploaded files, the keys, HTTPS and the scheduled jobs.

| Cloud                        | Template                                                                  | One command                       |
| ---------------------------- | ------------------------------------------------------------------------- | --------------------------------- |
| **AWS** ECS on Fargate       | [`aws/tech-radar.cfn.yaml`](aws/tech-radar.cfn.yaml) (CloudFormation)     | `install.sh --target aws`         |
| **Azure** Container Apps     | [`azure/main.bicep`](azure/main.bicep) (ARM: `azure/azuredeploy.json`)    | `install.sh --target azure`       |
| **Google Cloud** Run         | [`gcp/main.tf`](gcp/main.tf) (Terraform)                                  | `install.sh --target gcp`         |

> **Status: templates, not deployed.** CI checks them offline: `cfn-lint` passes, the Bicep
> compiles to the committed `azuredeploy.json`, and `terraform validate` passes. None has been
> deployed on a live account yet. What they rely on was tested locally in 0.1.12: the site on a
> managed-style PostgreSQL whose owner is not a superuser, and the database address and passwords
> given as separate variables.

**These create billable resources** (a database server, a load balancer or NAT gateway on AWS,
always-on containers). Delete them when you are done (see [Deleting](#deleting)).

**Image access.** The templates pull `ghcr.io/e20e-tools/tech-radar-selfhost`. While that package
is private, give the cloud a registry login: on AWS a Secrets Manager secret
`{"username": "...", "password": "<token with read:packages>"}` as `RegistryCredentialsArn`; on
Azure the `registryUser` and `registryPassword` parameters; on Google Cloud copy the image into
your own Artifact Registry and change `local.image`. Or push the image to your own registry and
pass it as `Image` / `image`.

## What each template creates

|                    | AWS                                   | Azure                                  | Google Cloud                        |
| ------------------ | ------------------------------------- | -------------------------------------- | ----------------------------------- |
| Site               | ECS Fargate service (1–6 tasks)       | Container App (1–6 replicas)           | Cloud Run (1–N instances)           |
| Scheduled jobs     | A small Fargate task (`cron.mjs`)     | A small Container App (`cron.mjs`)     | 17 Cloud Scheduler jobs             |
| Database           | RDS PostgreSQL 17 (private)           | PostgreSQL Flexible Server 17          | Cloud SQL PostgreSQL 17 (private)   |
| Uploaded files     | EFS                                   | Azure Files                            | Cloud Storage (mounted)             |
| Keys               | Secrets Manager                       | Container App secrets                  | Secret Manager                      |
| HTTPS              | CloudFront, or your domain on the ALB | The generated address, or your domain  | The run.app address, or your domain |
| Backups            | RDS automatic backups, EFS backups    | Flexible Server backups (14 days)      | Cloud SQL backups + PITR            |

The site prepares its database when it starts. On these platforms Server administration leaves
backups to the provider: restore with the provider's tools (a database snapshot plus the files).

## First administrator

Every template has a **setup code** output: run it (AWS CloudShell, Azure Cloud Shell, Google
Cloud Shell) to print the one-time code, then open `<url>/setup`. The installer prints it for you.

## AWS

```sh
aws cloudformation deploy --stack-name tech-radar --template-file deploy/cloud/aws/tech-radar.cfn.yaml \
  --capabilities CAPABILITY_IAM
aws cloudformation describe-stacks --stack-name tech-radar --query 'Stacks[0].Outputs'
```

Without `DomainName` the site gets HTTPS on its own `*.cloudfront.net` address. With your domain,
give `DomainName` and `CertificateArn` (an ACM certificate in the same region) and point the
domain to the `LoadBalancerDns` output. On an AWS Free plan account add
`--parameter-overrides DbInstanceClass=db.t4g.micro DbBackupRetentionDays=1`.

## Azure

```sh
az group create -n tech-radar-rg -l westeurope
az deployment group create -g tech-radar-rg -f deploy/cloud/azure/main.bicep \
  -p appSecret="$(openssl rand -hex 32)" dbOwnerPassword="Tr$(openssl rand -hex 20)9" \
     dbAppPassword="$(openssl rand -hex 24)"
```

Keep the three values: the site cannot read its data without `appSecret`, and Azure does not show
secure parameters again (the installer keeps them in `~/.tech-radar/azure-<group>.env`).

## Google Cloud

```sh
cd deploy/cloud/gcp
terraform init
terraform apply -var project=my-project
terraform output -raw setup_code    # the command that prints the setup code
```

Keep the Terraform folder (its state): the next `terraform apply -var image_tag=<version>` updates
the site.

## Updating

Run the installer again with the same target (it changes only the image), or: AWS
`aws cloudformation deploy … --parameter-overrides Image=ghcr.io/e20e-tools/tech-radar-selfhost:<version>`;
Azure `az containerapp update -n techradar -g <group> --image …` (and `techradar-jobs`);
Google `terraform apply -var image_tag=<version>`. The site brings the database up to date when it
starts.

## Deleting

`install.sh --target <cloud> --uninstall` removes the site and keeps the data;
`--uninstall --purge` deletes the data too. By hand: AWS `aws cloudformation delete-stack` (set
`DatabaseDeletionProtection=false` first; a final snapshot and the EFS file system are kept), Azure
`az group delete -n <group>`, Google `terraform destroy` (after turning off the database's deletion
protection).
