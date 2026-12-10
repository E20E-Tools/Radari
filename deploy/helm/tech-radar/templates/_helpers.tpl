{{- define "tech-radar.fullname" -}}
{{- if contains .Chart.Name .Release.Name -}}
{{- .Release.Name | trunc 63 | trimSuffix "-" -}}
{{- else -}}
{{- printf "%s-%s" .Release.Name .Chart.Name | trunc 63 | trimSuffix "-" -}}
{{- end -}}
{{- end -}}

{{- define "tech-radar.labels" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
app.kubernetes.io/version: {{ .Values.image.tag | default .Chart.AppVersion | quote }}
app.kubernetes.io/managed-by: {{ .Release.Service }}
helm.sh/chart: {{ printf "%s-%s" .Chart.Name .Chart.Version }}
{{- end -}}

{{- define "tech-radar.selector" -}}
app.kubernetes.io/name: {{ .Chart.Name }}
app.kubernetes.io/instance: {{ .Release.Name }}
{{- end -}}

{{- define "tech-radar.image" -}}
{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}
{{- end -}}

{{- define "tech-radar.secretName" -}}
{{- if .Values.secrets.create -}}{{ include "tech-radar.fullname" . }}{{- else -}}{{ required "secrets.existingSecret is required when secrets.create=false" .Values.secrets.existingSecret }}{{- end -}}
{{- end -}}

{{/* CloudNativePG runs the database (postgres.cloudnativepg.enabled) instead of the StatefulSet. */}}
{{- define "tech-radar.cnpg" -}}
{{- if and .Values.postgres.enabled .Values.postgres.cloudnativepg.enabled -}}true{{- end -}}
{{- end -}}

{{- define "tech-radar.dbHost" -}}
{{- if include "tech-radar.cnpg" . -}}{{ include "tech-radar.fullname" . }}-pg-rw
{{- else if .Values.postgres.enabled -}}{{ include "tech-radar.fullname" . }}-postgres{{- else -}}{{ required "externalDatabase.host is required when postgres.enabled=false" .Values.externalDatabase.host }}{{- end -}}
{{- end -}}

{{- define "tech-radar.dbAddress" -}}
{{- if .Values.postgres.enabled -}}
{{ include "tech-radar.dbHost" . }}:5432/radar
{{- else -}}
{{ include "tech-radar.dbHost" . }}:{{ .Values.externalDatabase.port }}/{{ .Values.externalDatabase.database }}
{{- end -}}
{{- end -}}

{{- define "tech-radar.ownerUser" -}}
{{- if .Values.postgres.enabled -}}radar_owner{{- else -}}{{ .Values.externalDatabase.ownerUser }}{{- end -}}
{{- end -}}

{{- define "tech-radar.secretEnv" -}}
- name: {{ .name }}
  valueFrom:
    secretKeyRef:
      name: {{ include "tech-radar.secretName" .root }}
      key: {{ .key }}
      {{- if .optional }}
      optional: true
      {{- end }}
{{- end -}}

{{/* Environment of the web app. The passwords come first: $(NAME) in a later value refers to them. */}}
{{- define "tech-radar.appEnv" -}}
{{ include "tech-radar.secretEnv" (dict "root" . "name" "APP_SECRET" "key" "app-secret") }}
{{ include "tech-radar.secretEnv" (dict "root" . "name" "DB_OWNER_PASSWORD" "key" "db-owner-password") }}
{{ include "tech-radar.secretEnv" (dict "root" . "name" "DB_APP_PASSWORD" "key" "db-app-password") }}
- name: DATABASE_URL
  value: "postgres://radar_app:$(DB_APP_PASSWORD)@{{ include "tech-radar.dbAddress" . }}"
- name: DATABASE_OWNER_URL
  value: "postgres://{{ include "tech-radar.ownerUser" . }}:$(DB_OWNER_PASSWORD)@{{ include "tech-radar.dbAddress" . }}"
{{- if and (not .Values.postgres.enabled) .Values.externalDatabase.ssl }}
- name: DATABASE_SSL
  value: {{ .Values.externalDatabase.ssl | quote }}
{{- end }}
- name: SITE_URL
  value: {{ required "siteUrl is required" .Values.siteUrl | trimSuffix "/" | quote }}
# The admin panel leaves the address, HTTPS and backups to the cluster.
- name: RADAR_PLATFORM
  value: {{ if .Values.openshift.enabled }}openshift{{ else }}kubernetes{{ end }}
- name: TRUST_PROXY_HOPS
  value: {{ .Values.trustProxyHops | quote }}
- name: SMTP_HOST
  value: {{ .Values.smtp.host | quote }}
- name: SMTP_PORT
  value: {{ .Values.smtp.port | quote }}
- name: SMTP_USER
  value: {{ .Values.smtp.user | quote }}
- name: SMTP_FROM
  value: {{ .Values.smtp.from | quote }}
{{ include "tech-radar.secretEnv" (dict "root" . "name" "SMTP_PASSWORD" "key" "smtp-password" "optional" true) }}
{{ include "tech-radar.secretEnv" (dict "root" . "name" "OPENAI_API_KEY" "key" "openai-api-key" "optional" true) }}
{{ include "tech-radar.secretEnv" (dict "root" . "name" "GROQ_API_KEY" "key" "groq-api-key" "optional" true) }}
{{ include "tech-radar.secretEnv" (dict "root" . "name" "OPENROUTER_API_KEY" "key" "openrouter-api-key" "optional" true) }}
{{- if .Values.metrics.enabled }}
{{ include "tech-radar.secretEnv" (dict "root" . "name" "METRICS_TOKEN" "key" "metrics-token" "optional" true) }}
{{- end }}
{{- with .Values.backup.encryption.publicKey }}
- name: BACKUP_PUBLIC_KEY
  value: {{ . | trim | quote }}
{{- end }}
{{- end -}}

{{/* The image runs as user 1000, group 0 (also under random user ids). OpenShift assigns the user
     and group itself (restricted-v2): setting them there would be refused. */}}
{{- define "tech-radar.podSecurity" -}}
runAsNonRoot: true
{{- if not .Values.openshift.enabled }}
runAsUser: 1000
runAsGroup: 0
fsGroup: 0
{{- end }}
seccompProfile:
  type: RuntimeDefault
{{- end -}}

{{- define "tech-radar.containerSecurity" -}}
allowPrivilegeEscalation: false
capabilities:
  drop: ["ALL"]
{{- end -}}

{{/* OpenShift runs pods under a random user id: the Debian postgres image supports that
     (nss_wrapper); the Alpine default is swapped for it in OpenShift mode. */}}
{{- define "tech-radar.postgresImage" -}}
{{- if and .Values.openshift.enabled (eq .Values.postgres.image "postgres:17-alpine") -}}postgres:17{{- else -}}{{ .Values.postgres.image }}{{- end -}}
{{- end -}}

{{/*
The backups volume is also mounted (read-only, unused) in a long-running pod, so it is bound at
install: with WaitForFirstConsumer storage (local-path, K3s, kind, most CSI) it would stay Pending
until the first backup, and `helm install --wait` (Rancher's default) would time out. That pod is
the web pod with one replica, else the single cron pod. Backup jobs run on its node.
*/}}
{{- define "tech-radar.backupsHolder" -}}
{{- if .Values.backup.enabled -}}
{{- if and (eq (int .Values.replicaCount) 1) (not .Values.autoscaling.enabled) -}}web{{- else if .Values.cron.enabled -}}cron{{- end -}}
{{- end -}}
{{- end -}}
{{- define "tech-radar.backupsInWeb" -}}
{{- if eq (include "tech-radar.backupsHolder" .) "web" -}}true{{- end -}}
{{- end -}}

{{/* Pod spec of a backup run: shared by the daily CronJob and the pre-upgrade hook.
     .task: "scheduled" (daily backup, retention, Sunday restore test) or "pre-update" (backup and restore test). */}}
{{- define "tech-radar.backupJobSpec" -}}
backoffLimit: 1
template:
  metadata:
    labels:
      {{- include "tech-radar.selector" . | nindent 6 }}
      app.kubernetes.io/component: backup
  spec:
    restartPolicy: Never
    securityContext:
      {{- if not .Values.openshift.enabled }}
      # The postgres image's own user (70), as the database pod.
      runAsNonRoot: true
      runAsUser: 70
      runAsGroup: 70
      fsGroup: 70
      {{- else }}
      runAsNonRoot: true
      {{- end }}
      seccompProfile:
        type: RuntimeDefault
    {{- $near := include "tech-radar.backupsHolder" . }}
    {{- if and (not $near) (eq .Values.storage.accessMode "ReadWriteOnce") (gt (int .Values.replicaCount) 0) }}
    {{- $near = "web" }}
    {{- end }}
    {{- if $near }}
    # Next to the pod that holds the backups volume (or the ReadWriteOnce uploads volume).
    affinity:
      podAffinity:
        requiredDuringSchedulingIgnoredDuringExecution:
          - topologyKey: kubernetes.io/hostname
            labelSelector:
              matchLabels:
                {{- include "tech-radar.selector" . | nindent 16 }}
                app.kubernetes.io/component: {{ $near }}
    {{- end }}
    {{- with .Values.imagePullSecrets }}
    imagePullSecrets:
      {{- toYaml . | nindent 6 }}
    {{- end }}
    containers:
      - name: backup
        image: {{ include "tech-radar.postgresImage" . }}
        {{- if eq .task "scheduled" }}
        command: ["/bin/sh", "/opt/backup/backup.sh", "scheduled"]
        {{- else }}
        command: ["/bin/sh", "-ec"]
        args:
          - |
            result=$(sh /opt/backup/backup.sh once pre-update)
            file=$(printf '%s\n' "$result" | tail -n 1)
            case "$file" in radar-*.tar) ;; *) echo "Pre-upgrade backup did not produce an archive." >&2; exit 1 ;; esac
            exec sh /opt/backup/backup.sh once restore-test "$file"
        {{- end }}
        env:
          {{- include "tech-radar.secretEnv" (dict "root" . "name" "DB_OWNER_PASSWORD" "key" "db-owner-password") | nindent 10 }}
          - name: BACKUP_DATABASE_URL
            value: "postgres://{{ include "tech-radar.ownerUser" . }}:$(DB_OWNER_PASSWORD)@{{ include "tech-radar.dbAddress" . }}{{ if and (not .Values.postgres.enabled) .Values.externalDatabase.ssl }}?sslmode={{ .Values.externalDatabase.ssl }}{{ end }}"
          - name: BACKUP_KEEP_DAYS
            value: {{ .Values.backup.keepDays | quote }}
          # Writable places for a non-root user (the compose service uses its own volumes).
          - name: BACKUP_INCOMING
            value: /tmp/incoming
          - name: BACKUP_WORK
            value: /tmp/work
        volumeMounts:
          - name: script
            mountPath: /opt/backup
          - name: backups
            mountPath: /backups
          - name: storage
            mountPath: /data/storage
            readOnly: true
          - name: tmp
            mountPath: /tmp
        securityContext:
          {{- include "tech-radar.containerSecurity" . | nindent 10 }}
        resources:
          requests: { cpu: 50m, memory: 128Mi }
          limits: { memory: 1Gi }
    volumes:
      - name: script
        configMap:
          name: {{ include "tech-radar.fullname" . }}-backup
      - name: backups
        persistentVolumeClaim:
          claimName: {{ include "tech-radar.fullname" . }}-backups
      - name: storage
        persistentVolumeClaim:
          claimName: {{ .Values.storage.existingClaim | default (printf "%s-storage" (include "tech-radar.fullname" .)) }}
      - name: tmp
        emptyDir: {}
{{- end -}}

{{/* The owner password, base64: rendered by two templates (the release Secret and the CloudNativePG
     owner Secret), so a generated value is kept in .Values for the second one. */}}
{{- define "tech-radar.ownerPasswordB64" -}}
{{- $root := .root -}}
{{- if $root.Values.secrets.dbOwnerPassword -}}{{ $root.Values.secrets.dbOwnerPassword | b64enc }}
{{- else if hasKey .old "db-owner-password" -}}{{ index .old "db-owner-password" }}
{{- else -}}
{{- /* Not under .Values.secrets: tech-radar.secretChecksum hashes that. */ -}}
{{- if not (hasKey $root.Values "generatedOwnerPassword") -}}
{{- $_ := set $root.Values "generatedOwnerPassword" (randAlphaNum 32) -}}
{{- end -}}
{{ $root.Values.generatedOwnerPassword | b64enc }}
{{- end -}}
{{- end -}}

{{/* Secret value: from values.yaml, else the one already in the cluster, else random. */}}
{{- define "tech-radar.keep" -}}
{{- if .value -}}{{ .value | b64enc }}{{- else if hasKey .old .key -}}{{ index .old .key }}{{- else -}}{{ randAlphaNum .length | b64enc }}{{- end -}}
{{- end -}}

{{/*
Restarts the pods when a key given in the values changes. Not a hash of the rendered Secret: on the
first install its generated keys differ between renders, so the operator's (and helm's) next render
would see a change and upgrade the release once more for nothing.
*/}}
{{- define "tech-radar.secretChecksum" -}}
{{- toJson (list .Values.secrets .Values.smtp.password .Values.ai .Values.metrics.enabled) | sha256sum -}}
{{- end }}
