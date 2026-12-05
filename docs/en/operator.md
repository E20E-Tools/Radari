# Operator (OperatorHub / OLM)

A Helm-based operator ([operator-sdk](https://sdk.operatorframework.io/) `helm-operator`) that
installs the chart in [`deploy/helm/tech-radar`](../../deploy/helm/tech-radar/values.yaml). Each
`TechRadar` resource (`tech-radar.e20e-tools.github.io/v1alpha1`) is one Helm release named after
the resource; its `spec` holds the chart values. Use it when your cluster installs software
through OLM (OpenShift's OperatorHub); otherwise [Helm](helm.md) is simpler.

```yaml
apiVersion: tech-radar.e20e-tools.github.io/v1alpha1
kind: TechRadar
metadata:
  name: tech-radar
spec:
  siteUrl: https://radar.example.com
  openshift:
    enabled: true # on OpenShift: random user ids and a Route
```

Then print the setup code and open `<siteUrl>/setup`:

```sh
kubectl exec deploy/tech-radar -- node selfhost/scripts/setup-code.mjs
```

Changing the `spec` upgrades the release (with the backup before the upgrade); deleting the resource
uninstalls it (the Secret, the uploaded files and the backups stay, as with `helm uninstall`). Never
put passwords in the `spec`: it is stored in plain text. Use `secrets.create: false` with
`secrets.existingSecret`.

With the CloudNativePG operator in the cluster, `spec.postgres.cloudnativepg.enabled: true` runs the
database as a CloudNativePG `Cluster` ([Helm guide](helm.md#postgresql-high-availability-cloudnativepg));
the operator's permissions include it, and CI installs it this way on kind.

## Install the operator

From a release, with the [Operator Lifecycle Manager](https://olm.operatorframework.io/) installed
(OpenShift has it):

```sh
operator-sdk run bundle ghcr.io/e20e-tools/tech-radar-operator-bundle:<version> -n tech-radar
kubectl -n tech-radar apply -f deploy/operator/samples/techradar.yaml
```

Without OLM, run the operator image directly (as on CI): apply the CRD from
`deploy/operator/bundle/manifests/`, then a Deployment of
`ghcr.io/e20e-tools/tech-radar-operator:<version>` with a ServiceAccount that has the permissions
listed in the ClusterServiceVersion.

| File                     |                                                                                      |
| ------------------------ | ------------------------------------------------------------------------------------ |
| `watches.yaml`           | maps `TechRadar` to the chart; `dryRunOption: server` keeps generated keys stable    |
| `Dockerfile`             | operator image, built from the repository root (the chart is copied, not duplicated) |
| `bundle/`                | OLM bundle: ClusterServiceVersion (permissions, deployment, description), CRD        |
| `bundle.Dockerfile`      | bundle image for `operator-sdk run bundle` and catalogs                              |
| `samples/techradar.yaml` | a minimal `TechRadar`                                                                |

On a release tag the Publish workflow builds `ghcr.io/e20e-tools/tech-radar-operator:<version>`
(amd64 and arm64) and `tech-radar-operator-bundle:<version>`. CI validates the bundle
(`operator-sdk bundle validate`, operatorframework suite) and runs the operator on a K3s cluster:
install, no upgrade on reconciles without changes, one upgrade per spec change, keys kept.

**Status:** channel `alpha`. Not yet listed in the community catalogs (OperatorHub.io, the OpenShift
console): that needs a pull request to
[k8s-operatorhub/community-operators](https://github.com/k8s-operatorhub/community-operators) and
[redhat-openshift-ecosystem/community-operators-prod](https://github.com/redhat-openshift-ecosystem/community-operators-prod)
by the owner. Not yet run on a real OpenShift cluster.
