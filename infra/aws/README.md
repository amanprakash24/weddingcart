# Shaadi Shopping on AWS: Phase 2 runbook

Plan and reasons: [docs/deployment/aws-migration-plan.md](../../docs/deployment/aws-migration-plan.md). This folder is Phase 2:
the AWS setup, written down so that it is built the same way every time and nothing is clicked together by hand.

Decided 24 Dec 2026:
- **Region:** Mumbai (`ap-south-1`) for both the app and the database. They must stay in one region.
- **DNS:** moves to Route 53.
- **Servers:** 1 task.
- **Budget alarm:** $80 a month.

Until Phase 5 (cutover), none of this is used by the live site. The site stays on Vercel + Supabase, and the AWS copy runs on
its own `…ecs.ap-south-1.on.aws` address.

| File | What it is |
|---|---|
| `foundation.yml` | Budget alarm, database, image store, settings store, and access roles (one CloudFormation stack) |
| `service.yml` | The app itself on ECS Express Mode: HTTPS address, load balancer, health check `/api/health` |
| `copy-data.sh` | Copies today's live database into RDS and checks the row counts of every table (tested locally 24 Dec: 104 tables match) |
| `run-copy.sh` | Runs `copy-data.sh` inside AWS, next to the private database |
| `.github/workflows/aws-image.yml` | Builds the image and pushes it to AWS (started by hand) |
| `.github/workflows/docker-image.yml` | Checks on every relevant PR that the image builds and starts |

The database:
- is never reachable from the internet; only the app's security group can connect to it;
- has deletion protection;
- keeps 7 days of automatic backups;
- keeps a final snapshot if the stack is ever deleted;
- is encrypted.

RDS keeps the master password and rotates it itself. The app uses its own login, `shaadi_app`.

## Step 0: AWS access (account owner, once)

1. Sign in to AWS account `018157124119` as its owner.
2. Create an **IAM Identity Center** user with the `AdministratorAccess` permission set, to use for this work.
   - Don't use the root user.
   - Don't use the Bedrock key on the dev machine.
3. Turn on MFA for that user.
4. Everything below runs in **AWS CloudShell**: the terminal button at the top of the AWS console, region **Asia Pacific
   (Mumbai)**. It already has the AWS CLI, git and python3, so there's nothing to install, and passwords never sit on a
   laptop. Before starting:
   ```bash
   git clone https://github.com/amanprakash24/weddingcart.git && cd weddingcart
   aws sts get-caller-identity    # should show the new admin user, not root
   ```

## Step 1: Create the foundation (about 15 minutes, mostly the database)

```bash
VPC=$(aws ec2 describe-vpcs --region ap-south-1 --filters Name=is-default,Values=true --query 'Vpcs[0].VpcId' --output text)
CIDR=$(aws ec2 describe-vpcs --region ap-south-1 --vpc-ids "$VPC" --query 'Vpcs[0].CidrBlock' --output text)
SUBNETS=$(aws ec2 describe-subnets --region ap-south-1 --filters Name=vpc-id,Values="$VPC" Name=default-for-az,Values=true --query 'Subnets[].SubnetId' --output text | tr '\t' ',')
echo "$VPC $CIDR $SUBNETS"    # a vpc-…, usually 172.31.0.0/16, and 2–3 subnets
aws cloudformation deploy --region ap-south-1 --stack-name shaadishopping-foundation \
  --template-file infra/aws/foundation.yml --capabilities CAPABILITY_NAMED_IAM \
  --parameter-overrides VpcId="$VPC" VpcCidr="$CIDR" SubnetIds="$SUBNETS" BudgetEmail=<the email for cost alerts>
```

- If the deploy stops with "Provider with url https://token.actions.githubusercontent.com already exists", run it again
  with `CreateGitHubOidcProvider=false` added.
- If there's no default VPC, create one first: `aws ec2 create-default-vpc --region ap-south-1`.
- Check: `aws cloudformation describe-stacks --region ap-south-1 --stack-name shaadishopping-foundation --query 'Stacks[0].Outputs'`.

## Step 2: Fill in the settings (account owner, in the AWS console)

1. Open **Secrets Manager → `shaadishopping/app` → Retrieve secret value → Edit**.
2. Replace every `FILL_ME` with **today's value from Vercel**: Project → Settings → Environment Variables → Production.
   - `BANK_ACCOUNT_ENCRYPTION_KEY` **must be exactly today's value**. With a different key, saved bank details can't be read.
   - `VENDOR_RESUME_SECRET`: if Vercel doesn't have it, put any long random text.
   - `NEXTAUTH_SECRET` is already filled with a new random value. That means everyone signs in again after cutover, and
     links signed with the old value stop working. That's intended.
   - `SOURCE_DATABASE_URL`: today's live database, from Supabase → Connect → **Session pooler (port 5432)**. It's used only
     by the copy, and is removed after cutover.
   - Leave `DATABASE_URL` and `DIRECT_URL` for step 3.
3. Never paste these values into chat, the repo, or a terminal.

## Step 3: The app's database address

1. Open **Secrets Manager → `shaadishopping/db-app` → Retrieve secret value** and copy the `password`.
2. Get the database host: `aws cloudformation describe-stacks --region ap-south-1 --stack-name shaadishopping-foundation --query "Stacks[0].Outputs[?OutputKey=='DatabaseEndpoint'].OutputValue" --output text`
3. In `shaadishopping/app`, set **both** `DATABASE_URL` and `DIRECT_URL` to:
   `postgresql://shaadi_app:<that password>@<that host>:5432/shaadishopping?sslmode=require`
   (no pooler is needed: the app talks to RDS directly).

## Step 4: Copy the data (a few minutes)

```bash
bash infra/aws/run-copy.sh
```

- It ends with **`ROW COUNTS MATCH (… tables)`** and exit code 0.
- It refuses to overwrite a database that already has tables. For the rehearsal and the cutover, run it as
  `RESTORE_OVERWRITE=yes bash infra/aws/run-copy.sh`.
- Copying reads the live database and doesn't change it.

## Step 5: Build the image (GitHub, about 10 minutes)

1. In GitHub → Settings → **Environments**, create `aws-production` and give it:
   - **Variables:** `AWS_DEPLOY_ROLE_ARN` (output `GitHubDeployRoleArn`), `ECR_REPOSITORY_URI` (output `ImageRepositoryUri`),
     `NEXT_PUBLIC_GA_MEASUREMENT_ID`, `NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_ID`, `NEXT_PUBLIC_GOOGLE_ADS_CONVERSION_LABEL`.
     Use the same values as in Vercel; they're public.
   - **Secret:** `BUILD_DATABASE_URL`, the same as `SOURCE_DATABASE_URL`. The build fills venue pages from real data, as
     Vercel's does.
2. Go to Actions → **AWS image** → Run workflow (on `main`). The summary shows the pushed image, `…/shaadishopping:<commit>`.

## Step 6: Start the app on its AWS address

```bash
o() { aws cloudformation describe-stacks --region ap-south-1 --stack-name shaadishopping-foundation --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
aws cloudformation deploy --region ap-south-1 --stack-name shaadishopping-app --template-file infra/aws/service.yml \
  --parameter-overrides ImageUri="$(o ImageRepositoryUri):<commit from step 5>" AppSecretsArn="$(o AppSecretsArn)" \
    AppSecurityGroupId="$(o AppSecurityGroupId)" SubnetIds="$SUBNETS" TaskExecutionRoleArn="$(o TaskExecutionRoleArn)" \
    InfrastructureRoleArn="$(o InfrastructureRoleArn)"
aws cloudformation describe-stacks --region ap-south-1 --stack-name shaadishopping-app --query "Stacks[0].Outputs"
```

1. Open the `ServiceUrl` it prints, which looks like `https://shaadishopping….ecs.ap-south-1.on.aws/`.
2. Redeploy once with `NextAuthUrl=<that ServiceUrl>` added, so admin sign-in works on that address while testing.
3. AWS notes that a brand-new role can take a minute to work. If the first try says "Unable to assume the service linked
   role", wait a minute and run it again.

**Phase 2 is done when** that address:
- serves the site with real data;
- passes the full test: `/plan` form → CRM inbox → lead → vendor selection → quote;
- lets the admin sign in.

## Things to check the first time (not yet seen in a real account)

- **Outgoing internet from the app task.** It needs this to reach ECR, Cloudinary, WhatsApp and Razorpay. AWS documents
  that Express Mode puts its load balancer in the default VPC's public subnets, but not whether the tasks get a public IP.
  - If the service never becomes healthy and its log says it can't pull the image or reach the internet, that's this.
  - The fix is a standard ECS service with `assignPublicIp: ENABLED` (as `run-copy.sh` uses). It's a small template change.
- **`www.shaadishopping.com` on the service.** It's added at cutover (Phase 5) with Route 53 and an ACM certificate.
  AWS's Express Mode pages read so far don't describe custom domains, so that step gets its own short runbook before the
  rehearsal.

## Cost

About $55–70 a month for 1 task, the load balancer, the database and logs. The budget alarm emails at 80% of $80, and
when the month's forecast passes $80.

## Undo

- Before cutover, deleting the `shaadishopping-app` stack removes the app and nothing else.
- The database stack can't be deleted while deletion protection is on, and that's by design. Turning it off is a
  deliberate, separate step, and a final snapshot is kept anyway.
