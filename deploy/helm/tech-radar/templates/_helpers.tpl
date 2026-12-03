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

{{- define "tech-radar.dbHost" -}}
{{- if .Values.postgres.enabled -}}{{ include "tech-radar.fullname" . }}-postgres{{- else -}}{{ required "externalDatabase.host is required when postgres.enabled=false" .Values.externalDatabase.host }}{{- end -}}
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
  value: kubernetes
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
{{- end -}}

{{/* The image runs as user 1000, group 0 (also under random user ids). */}}
{{- define "tech-radar.podSecurity" -}}
runAsNonRoot: true
runAsUser: 1000
runAsGroup: 0
fsGroup: 0
seccompProfile:
  type: RuntimeDefault
{{- end -}}

{{- define "tech-radar.containerSecurity" -}}
allowPrivilegeEscalation: false
capabilities:
  drop: ["ALL"]
{{- end -}}

{{/* Secret value: from values.yaml, else the one already in the cluster, else random. */}}
{{- define "tech-radar.keep" -}}
{{- if .value -}}{{ .value | b64enc }}{{- else if hasKey .old .key -}}{{ index .old .key }}{{- else -}}{{ randAlphaNum .length | b64enc }}{{- end -}}
{{- end -}}
