#!/usr/bin/env bash
# Runs infra/aws/copy-data.sh as a one-off Fargate task in the default VPC (README step 4). Run it from AWS CloudShell in
# ap-south-1 after cloning the repo there:  bash infra/aws/run-copy.sh            (first copy, into an empty database)
#                                           RESTORE_OVERWRITE=yes bash infra/aws/run-copy.sh   (rehearsal / cutover)
# It reads everything from the foundation stack's outputs; no password passes through this shell or its history.
set -euo pipefail
REGION=ap-south-1
STACK=shaadishopping-foundation
out() { aws cloudformation describe-stacks --region "$REGION" --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
CLUSTER=$(out ClusterName); DB_HOST=$(out DatabaseEndpoint); MASTER=$(out DatabaseMasterSecretArn)
APP_SECRETS=$(out AppSecretsArn); APP_LOGIN=$(out DatabaseAppLoginArn); EXEC_ROLE=$(out TaskExecutionRoleArn); SG=$(out AppSecurityGroupId)
VPC=$(aws ec2 describe-security-groups --region "$REGION" --group-ids "$SG" --query 'SecurityGroups[0].VpcId' --output text)
SUBNETS=$(aws ec2 describe-subnets --region "$REGION" --filters Name=vpc-id,Values="$VPC" Name=default-for-az,Values=true --query 'Subnets[].SubnetId' --output text | tr '\t' ',')
HERE=$(cd "$(dirname "$0")" && pwd)

TASKDEF=$(python3 - "$HERE/copy-data.sh" "$EXEC_ROLE" "$MASTER" "$APP_SECRETS" "$APP_LOGIN" "$DB_HOST" "$REGION" "${RESTORE_OVERWRITE:-no}" <<'PY'
import json, sys
script, role, master, app, login, host, region, overwrite = sys.argv[1:]
print(json.dumps({
  "family": "shaadishopping-copy-data", "requiresCompatibilities": ["FARGATE"], "networkMode": "awsvpc",
  "cpu": "1024", "memory": "2048", "executionRoleArn": role,
  "runtimePlatform": {"cpuArchitecture": "X86_64", "operatingSystemFamily": "LINUX"},
  "containerDefinitions": [{
    "name": "copy", "image": "public.ecr.aws/docker/library/postgres:17", "essential": True,
    "entryPoint": ["sh", "-c"], "command": [open(script).read()],
    "environment": [{"name": "TARGET_HOST", "value": host}, {"name": "RESTORE_OVERWRITE", "value": overwrite}],
    "secrets": [
      {"name": "SOURCE_DATABASE_URL", "valueFrom": app + ":SOURCE_DATABASE_URL::"},
      {"name": "TARGET_USER", "valueFrom": master + ":username::"},
      {"name": "PGPASSWORD", "valueFrom": master + ":password::"},
      {"name": "APP_DB_PASSWORD", "valueFrom": login + ":password::"}],
    "logConfiguration": {"logDriver": "awslogs", "options": {"awslogs-group": "/shaadishopping/copy-data", "awslogs-region": region, "awslogs-stream-prefix": "copy"}}
  }]}))
PY
)
ARN=$(aws ecs register-task-definition --region "$REGION" --cli-input-json "$TASKDEF" --query 'taskDefinition.taskDefinitionArn' --output text)
TASK=$(aws ecs run-task --region "$REGION" --cluster "$CLUSTER" --launch-type FARGATE --task-definition "$ARN" \
  --network-configuration "awsvpcConfiguration={subnets=[$SUBNETS],securityGroups=[$SG],assignPublicIp=ENABLED}" \
  --query 'tasks[0].taskArn' --output text)
echo "copy task started: $TASK — waiting for it to finish…"
aws ecs wait tasks-stopped --region "$REGION" --cluster "$CLUSTER" --tasks "$TASK"
CODE=$(aws ecs describe-tasks --region "$REGION" --cluster "$CLUSTER" --tasks "$TASK" --query 'tasks[0].containers[0].exitCode' --output text)
echo "exit code: $CODE  (log: CloudWatch → /shaadishopping/copy-data)"
aws logs tail /shaadishopping/copy-data --region "$REGION" --since 30m | tail -25
test "$CODE" = 0
