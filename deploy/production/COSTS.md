# PROD-03A · Frankfurt monthly estimate

This page describes the unchanged `original` baseline. See [PROD-03A.1](PROFILES.md) for the five-profile comparison and constraints.

**$207.06/month or $2,484.76/year** for the proposed two-zone health service. The database and networking foundation on its own is **$133.42/month**. These are alternative stages of the same stack. Do not add the two amounts. No AWS resources were created.

USD on-demand rates in eu-central-1 retrieved 30 December 2026. The model uses 730 hours per average month and rounds each total once. Yearly cost uses twelve unrounded months. Actual bills depend on metered traffic, calendar hours, standby capacity and retention. [AWS Price List Bulk API](https://docs.aws.amazon.com/awsaccountbilling/latest/aboutv2/using-the-aws-price-list-bulk-api-fetching-price-list-files-manually.html) supplies the source data. Each linked price file is the regional revision used in [cost.mjs](cost.mjs). The calculator includes the individual SKU identifiers.

| Component | Monthly assumption and USD rate | USD |
| --- | --- | ---: |
| [RDS PostgreSQL](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonRDS/20261218175724/eu-central-1/index.json) | Multi-AZ db.t4g.small at 0.074 per hour including standby | 54.0200 |
| Multi-AZ gp3 storage | 30 GiB at 0.274 per GiB-month including standby | 8.2200 |
| Additional billable backups | Assumed 10 GB-month above included storage at 0.103 | 1.0300 |
| [ECS Fargate](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECS/20261210175500/eu-central-1/index.json) | Two Linux x86 tasks at 0.5 vCPU each, 0.04656 per vCPU-hour | 33.9888 |
| Fargate memory | Two tasks at 1 GiB each, 0.00511 per GiB-hour | 7.4606 |
| [VPC endpoints](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonVPC/20261214171413/eu-central-1/index.json) | ECR API, ECR registry, Logs and Secrets Manager in two zones, 0.012 per endpoint-hour per zone | 70.0800 |
| Endpoint traffic | 5 GB at 0.01 per GB | 0.0500 |
| Public IPv4 | Two load balancer addresses at 0.005 per address-hour | 7.3000 |
| [Application Load Balancer](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSELB/20261210175411/eu-central-1/index.json) | One at 0.027 per hour | 19.7100 |
| Load balancer usage | 0.1 LCU average at 0.008 per LCU-hour | 0.5840 |
| [Secrets Manager](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AWSSecretsManager/20261210175428/eu-central-1/index.json) | Two secrets at 0.40 and 1,000 requests at 0.000005 | 0.8050 |
| [ECR](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonECR/20261210175457/eu-central-1/index.json) | 2 GB-month of image layers at 0.10 | 0.2000 |
| [CloudWatch](https://pricing.us-east-1.amazonaws.com/offers/v1.0/aws/AmazonCloudWatch/20261217171758/eu-central-1/index.json) | Four alarms at 0.10, 5 GB ingestion at 0.63 and 2 GB-month archive at 0.0324 | 3.6148 |
| **Total** | **Health stack including foundation** | **207.0632** |

The foundation includes PostgreSQL compute and storage, all eight endpoint placements, two secrets and three database alarms. The service adds the probe image, load balancer, fourth alarm and the traffic, logging and extra backup allowances. With the same assumptions the service adds approximately $73.64/month. Running the foundation without tasks still incurs most of the cost. Wait to provision until the database runner, certificates and recovery procedure are ready for review.

## Limits and sensitivities

- Interface endpoints account for $70.08 monthly. The design keeps tasks off the public internet. No NAT gateway or internet-facing task is included. Any future issuer egress path must be priced and reviewed separately.
- Storage autoscaling can increase allocated storage to 100 GiB. At that limit add $19.18/month for gp3 relative to the 30 GiB estimate. Each extra 10 GB-month of charged backup storage adds $1.03. A sustained additional LCU adds $5.84/month.
- Excludes taxes, support, credits, discounts, existing Lightsail staging, third-party hosting and identity fees. No allowance for significant outbound or cross-zone traffic, extra ALB addresses, burst CPU charges, extra metrics, incident notifications, CA operations, trust-store object requests, scan fees, transient migration or recovery capacity, deployment overlap or retained resources. Confirm these before approving spend.
- No production AWS Pricing Calculator quote, account-specific discounts or usage measurements were available. This estimate applies only to the selected health stack. It excludes future sessions, real authentication, payments, storage and workload growth.

## Reproduce

Run `node deploy/production/cost.mjs` for the itemized price list, versioned URLs and both totals. Save each regional JSON file as its service code plus `.json` in an ignored directory, then run `node deploy/production/cost.mjs .tmp/prod03-prices`. The verifier compares revision, region, SKU and first-tier on-demand price against all 21 rates across the five profiles. Before PROD-03B, compare each pinned revision with the latest prices and update the snapshot and regression expectations if rates have changed.
