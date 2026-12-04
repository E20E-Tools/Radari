# Tech Radar on Google Cloud Run with Cloud SQL for PostgreSQL 17 (private address), a Cloud
# Storage bucket for uploaded files, Secret Manager and Cloud Scheduler.
#
#   cd deploy/cloud/gcp
#   terraform init
#   terraform apply -var project=my-project
#
# The keys and database passwords are generated here and kept in Secret Manager. Then print the
# one-time setup code (terraform output -raw setup_code shows the command) and create the first
# administrator at <url>/setup.
# The image is pulled through an Artifact Registry remote repository that mirrors ghcr.io,
# because Cloud Run only pulls from Artifact Registry or Docker Hub.

terraform {
  required_version = ">= 1.6"
  required_providers {
    google = { source = "hashicorp/google", version = ">= 6.0" }
    random = { source = "hashicorp/random", version = ">= 3.6" }
  }
}

variable "project" { type = string }
variable "region" {
  type    = string
  default = "europe-west1"
}
variable "name" {
  type    = string
  default = "tech-radar"
}
variable "image_tag" {
  type    = string
  default = "0.1.12"
}
variable "sql_tier" {
  type    = string
  default = "db-custom-1-3840"
}
variable "max_instances" {
  description = "Site instances (uploaded files are in Cloud Storage, shared by all of them)."
  type        = number
  default     = 3
}
variable "site_url" {
  description = "Your own https address once a domain is mapped; empty = the run.app address."
  type        = string
  default     = ""
}

provider "google" {
  project = var.project
  region  = var.region
}

data "google_project" "this" {}

locals {
  services = [
    "run.googleapis.com", "sqladmin.googleapis.com", "artifactregistry.googleapis.com",
    "secretmanager.googleapis.com", "cloudscheduler.googleapis.com",
    "servicenetworking.googleapis.com", "compute.googleapis.com",
  ]
  image = "${var.region}-docker.pkg.dev/${var.project}/${google_artifact_registry_repository.ghcr.repository_id}/e20e-tools/tech-radar-selfhost:${var.image_tag}"
  # Cloud Run's deterministic address: https://<service>-<project number>.<region>.run.app
  url = var.site_url != "" ? var.site_url : "https://${var.name}-${data.google_project.this.number}.${var.region}.run.app"
  # The site's scheduled jobs and their times (UTC): the same list as selfhost/scripts/jobs.mjs
  # (a unit test keeps them equal).
  jobs = {
    "health-checks"         = "*/5 * * * *"
    "team-webhooks"         = "*/5 * * * *"
    "notification-email"    = "*/5 * * * *"
    "request-escalation"    = "7 * * * *"
    "ticketing"             = "23 4 * * *"
    "committee-reminders"   = "0 7 * * *"
    "evaluation-reminder"   = "13 7 * * *"
    "lifecycle-refresh"     = "41 3 * * *"
    "weekly-digest"         = "0 6 * * 1"
    "ai-trends"             = "17 5 * * 1"
    "exit-plan-reminders"   = "29 5 * * 1"
    "usage-discovery"       = "11 2 * * 0"
    "radar-backup"          = "3 3 * * 0"
    "monthly-report"        = "0 7 1 * *"
    "ai-monthly-review"     = "0 5 1 * *"
    "quarterly-report"      = "7 6 1 1,4,7,10 *"
    "architecture-snapshot" = "13 3 1 * *"
  }
}

resource "google_project_service" "apis" {
  for_each           = toset(local.services)
  service            = each.value
  disable_on_destroy = false
}

# ---------- image: Artifact Registry remote repository for ghcr.io ----------
resource "google_artifact_registry_repository" "ghcr" {
  location      = var.region
  repository_id = "ghcr"
  format        = "DOCKER"
  mode          = "REMOTE_REPOSITORY"
  remote_repository_config {
    description = "ghcr.io mirror"
    docker_repository {
      custom_repository { uri = "https://ghcr.io" }
    }
  }
  depends_on = [google_project_service.apis]
}

# ---------- private network for Cloud SQL ----------
data "google_compute_network" "default" {
  name       = "default"
  depends_on = [google_project_service.apis]
}

resource "google_compute_global_address" "private_services" {
  name          = "${var.name}-private-services"
  purpose       = "VPC_PEERING"
  address_type  = "INTERNAL"
  prefix_length = 16
  network       = data.google_compute_network.default.id
}

resource "google_service_networking_connection" "private" {
  network                 = data.google_compute_network.default.id
  service                 = "servicenetworking.googleapis.com"
  reserved_peering_ranges = [google_compute_global_address.private_services.name]
}

# ---------- database ----------
resource "random_password" "db_owner" {
  length  = 32
  special = false
}
resource "random_password" "db_app" {
  length  = 32
  special = false
}

resource "google_sql_database_instance" "db" {
  name                = "${var.name}-sql"
  database_version    = "POSTGRES_17"
  region              = var.region
  deletion_protection = true
  settings {
    tier    = var.sql_tier
    edition = "ENTERPRISE"
    ip_configuration {
      ipv4_enabled    = false
      private_network = data.google_compute_network.default.id
      ssl_mode        = "ENCRYPTED_ONLY"
    }
    backup_configuration {
      enabled                        = true
      start_time                     = "01:00"
      point_in_time_recovery_enabled = true
    }
  }
  depends_on = [google_service_networking_connection.private]
}

resource "google_sql_database" "radar" {
  name     = "radar"
  instance = google_sql_database_instance.db.name
}

# The database owner: the site creates its schema and its own login role (radar_app).
resource "google_sql_user" "postgres" {
  name     = "postgres"
  instance = google_sql_database_instance.db.name
  password = random_password.db_owner.result
}

# ---------- uploaded files ----------
resource "google_storage_bucket" "uploads" {
  name                        = "${var.project}-${var.name}-uploads"
  location                    = var.region
  uniform_bucket_level_access = true
  versioning { enabled = true }
}

# ---------- identity and secrets ----------
resource "google_service_account" "run" {
  account_id   = "${var.name}-run"
  display_name = "Tech Radar Cloud Run"
}

resource "google_storage_bucket_iam_member" "uploads" {
  bucket = google_storage_bucket.uploads.name
  role   = "roles/storage.objectUser"
  member = "serviceAccount:${google_service_account.run.email}"
}

resource "random_password" "app_secret" {
  length  = 64
  special = false
}
resource "random_password" "cron" {
  length  = 48
  special = false
}

locals {
  secrets = {
    "app-secret"        = random_password.app_secret.result
    "db-owner-password" = random_password.db_owner.result
    "db-app-password"   = random_password.db_app.result
    "cron-secret"       = random_password.cron.result
  }
}

resource "google_secret_manager_secret" "s" {
  for_each  = local.secrets
  secret_id = "${var.name}-${each.key}"
  replication {
    auto {}
  }
  depends_on = [google_project_service.apis]
}

resource "google_secret_manager_secret_version" "s" {
  for_each    = local.secrets
  secret      = google_secret_manager_secret.s[each.key].id
  secret_data = each.value
}

resource "google_secret_manager_secret_iam_member" "s" {
  for_each  = local.secrets
  secret_id = google_secret_manager_secret.s[each.key].id
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.run.email}"
}

# ---------- the site ----------
resource "google_cloud_run_v2_service" "app" {
  name                = var.name
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_ALL"
  deletion_protection = false

  template {
    service_account = google_service_account.run.email
    timeout         = "3600s"
    scaling {
      min_instance_count = 1
      max_instance_count = var.max_instances
    }
    vpc_access {
      egress = "PRIVATE_RANGES_ONLY"
      network_interfaces {
        network    = "default"
        subnetwork = "default"
      }
    }
    volumes {
      name = "uploads"
      gcs {
        bucket        = google_storage_bucket.uploads.name
        read_only     = false
        mount_options = ["uid=1000", "gid=0", "file-mode=664", "dir-mode=775"]
      }
    }
    containers {
      image = local.image
      ports { container_port = 3000 }
      resources {
        limits            = { cpu = "1", memory = "2Gi" }
        cpu_idle          = false # CPU always allocated: live updates and background work
        startup_cpu_boost = true
      }
      volume_mounts {
        name       = "uploads"
        mount_path = "/data/storage"
      }
      dynamic "env" {
        for_each = {
          SITE_URL         = local.url
          RADAR_PLATFORM   = "cloudrun"
          DB_HOST          = google_sql_database_instance.db.private_ip_address
          DB_NAME          = "radar"
          DB_OWNER_USER    = "postgres"
          DATABASE_SSL     = "require"
          TRUST_PROXY_HOPS = "1"
        }
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = {
          APP_SECRET        = "app-secret"
          DB_OWNER_PASSWORD = "db-owner-password"
          DB_APP_PASSWORD   = "db-app-password"
          CRON_SECRET       = "cron-secret"
        }
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = google_secret_manager_secret.s[env.value].secret_id
              version = "latest"
            }
          }
        }
      }
      startup_probe {
        http_get { path = "/_selfhost/v1/health" }
        period_seconds    = 10
        failure_threshold = 30
      }
      liveness_probe {
        http_get { path = "/_selfhost/v1/health" }
        period_seconds = 30
      }
    }
  }

  depends_on = [
    google_secret_manager_secret_version.s,
    google_secret_manager_secret_iam_member.s,
    google_sql_database.radar,
    google_sql_user.postgres,
  ]
}

resource "google_cloud_run_v2_service_iam_member" "public" {
  name     = google_cloud_run_v2_service.app.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}

# ---------- scheduled jobs: Cloud Scheduler calls each job on the site ----------
resource "google_cloud_scheduler_job" "jobs" {
  for_each         = local.jobs
  name             = "${var.name}-${each.key}"
  region           = var.region
  schedule         = each.value
  time_zone        = "Etc/UTC"
  attempt_deadline = "900s"
  http_target {
    http_method = "POST"
    uri         = "${local.url}/api/public/jobs/${each.key}"
    headers     = { Authorization = "Bearer ${random_password.cron.result}" }
  }
  depends_on = [google_project_service.apis, google_cloud_run_v2_service.app]
}

output "url" {
  value       = local.url
  description = "The site: /setup creates the first administrator; then sign in at /auth."
}

output "setup_code" {
  description = "Run this in Cloud Shell to print the one-time code for <url>/setup."
  value       = "gcloud secrets versions access latest --project ${var.project} --secret ${google_secret_manager_secret.s["app-secret"].secret_id} | node -e 'const c=require(\"crypto\");let k=\"\";process.stdin.on(\"data\",d=>k+=d).on(\"end\",()=>{const b=Buffer.from(c.hkdfSync(\"sha256\",k.trim(),\"tech-radar-selfhost\",\"first-admin-setup-code\",10));const a=\"ABCDEFGHJKLMNPQRSTUVWXYZ23456789\";let o=\"\";for(const x of b)o+=a[x%32];console.log(o.slice(0,5)+\"-\"+o.slice(5))})'"
}
