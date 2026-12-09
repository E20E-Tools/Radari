# Tech Radar self-hosted

Run Tech Radar on your own servers: Docker Compose, Coolify, Kubernetes (Helm), Rancher, OpenShift, or a
cloud container service. No Vercel and no Supabase are needed. The same image runs everywhere.

**Downloads:** the whole guide as [PDF](Tech-Radar-Deployment-Guide.pdf) or
[Word](Tech-Radar-Deployment-Guide.docx).

## Choose where to run it

| Where                                    | Best for                                                      | Guide                                           |
| ---------------------------------------- | ------------------------------------------------------------- | ----------------------------------------------- |
| **Docker Compose** on one server         | The simplest: a setup wizard, HTTPS, backups from the panel   | [Install](install.md#a-linux-server)            |
| **Coolify**                              | A server you manage with Coolify (Git deploys, its own HTTPS) | [Coolify](coolify.md)                           |
| **Windows or Mac** (Docker Desktop)      | A trial or a small team                                       | [Install](install.md#a-windows-or-mac-computer) |
| **Several sites** on one server          | Separate radars with their own address and data               | [Several sites](multiple-sites.md)              |
| **Kubernetes** with Helm (or plain YAML) | Any cluster: k3s, AKS, EKS, GKE, on-premises                  | [Kubernetes](helm.md)                           |
| **Rancher**                              | Clusters managed by Rancher                                   | [Rancher](helm.md#rancher)                      |
| **OpenShift / OKD**                      | Red Hat clusters                                              | [OpenShift](helm.md#openshift)                  |
| **AWS, Azure, Google Cloud**             | Managed containers and database (templates)                   | [Cloud](cloud.md)                               |
| **GitOps** (Argo CD, Fleet)              | Staging and production driven from Git                        | [GitOps](gitops.md)                             |
| **No internet access**                   | Air-gapped networks                                           | [Offline bundle](airgap.md)                     |
| **OperatorHub** (OLM)                    | Clusters that install software through operators              | [Operator](operator.md)                         |

The one-command installer covers most of these: see [Install](install.md#one-command). Which
platforms were tested, and how: [Platforms](platforms.md).
