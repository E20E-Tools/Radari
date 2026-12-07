// Tech Radar on Azure Container Apps: one deployment creates everything in a resource group.
//
//   az group create -n tech-radar-rg -l westeurope
//   az deployment group create -g tech-radar-rg -f deploy/cloud/azure/main.bicep \
//     -p appSecret="$(openssl rand -hex 32)" dbOwnerPassword="$(openssl rand -base64 24)" \
//        dbAppPassword="$(openssl rand -hex 24)"
//
// Resources: Log Analytics, a Container Apps environment, PostgreSQL Flexible Server 17, a storage
// account with an Azure Files share (uploaded files), the Tech Radar container app and a small
// scheduled-jobs container app. The site prepares the database on start. Then print the one-time
// setup code (the setupCode output) and create the first administrator at <url>/setup.
// azuredeploy.json is this file compiled (az bicep build): the Deploy to Azure button uses it.

@description('Location for all resources.')
param location string = resourceGroup().location

@description('Short name used as a prefix for resource names (lowercase letters and digits).')
@minLength(3)
@maxLength(12)
param name string = 'techradar'

@description('Container image of Tech Radar.')
param image string = 'ghcr.io/e20e-tools/tech-radar-selfhost:1.0.13'

@description('Root key of the site (APP_SECRET, 32+ characters). Never change it after the first start.')
@secure()
@minLength(32)
param appSecret string

@description('Password of the PostgreSQL administrator (the database owner): 16+ characters with upper- and lowercase letters and digits or symbols.')
@secure()
@minLength(16)
param dbOwnerPassword string

@description('Password of the site\'s own database login role (radar_app), 16+ characters.')
@secure()
@minLength(16)
param dbAppPassword string

@description('Only for a private image: the registry user and a token with read access (e.g. ghcr.io, read:packages). Empty = a public image.')
param registryUser string = ''

@secure()
param registryPassword string = ''

@description('PostgreSQL compute tier and size.')
param postgresSku string = 'Standard_B1ms'
param postgresTier string = 'Burstable'

@description('Your own address (https://radar.example.com) once a custom domain is bound; empty = the generated address.')
param siteUrl string = ''

@description('Site replicas (uploaded files are on Azure Files, shared by all of them).')
@minValue(1)
@maxValue(6)
param maxReplicas int = 3

var suffix = uniqueString(resourceGroup().id)
var pgAdmin = 'radaradmin'
var registryServer = split(image, '/')[0]
var privateImage = !empty(registryUser)

resource logs 'Microsoft.OperationalInsights/workspaces@2023-09-01' = {
  name: '${name}-logs-${suffix}'
  location: location
  properties: {
    sku: { name: 'PerGB2018' }
    retentionInDays: 30
  }
}

resource env 'Microsoft.App/managedEnvironments@2024-03-01' = {
  name: '${name}-env'
  location: location
  properties: {
    appLogsConfiguration: {
      destination: 'log-analytics'
      logAnalyticsConfiguration: {
        customerId: logs.properties.customerId
        sharedKey: logs.listKeys().primarySharedKey
      }
    }
  }
}

resource pg 'Microsoft.DBforPostgreSQL/flexibleServers@2024-08-01' = {
  name: '${name}-pg-${suffix}'
  location: location
  sku: { name: postgresSku, tier: postgresTier }
  properties: {
    version: '17'
    administratorLogin: pgAdmin
    administratorLoginPassword: dbOwnerPassword
    storage: { storageSizeGB: 32 }
    backup: { backupRetentionDays: 14, geoRedundantBackup: 'Disabled' }
    highAvailability: { mode: 'Disabled' }
  }
}

// Azure allows only listed extensions; the site needs pgcrypto.
resource pgExtensions 'Microsoft.DBforPostgreSQL/flexibleServers/configurations@2024-08-01' = {
  parent: pg
  name: 'azure.extensions'
  properties: { value: 'PGCRYPTO', source: 'user-override' }
}

resource pgDb 'Microsoft.DBforPostgreSQL/flexibleServers/databases@2024-08-01' = {
  parent: pg
  name: 'radar'
  dependsOn: [pgExtensions]
}

// 0.0.0.0 = allow connections from Azure services (the container apps). Use VNet integration
// instead for a private database.
resource pgAzure 'Microsoft.DBforPostgreSQL/flexibleServers/firewallRules@2024-08-01' = {
  parent: pg
  name: 'AllowAzureServices'
  properties: { startIpAddress: '0.0.0.0', endIpAddress: '0.0.0.0' }
}

resource storage 'Microsoft.Storage/storageAccounts@2023-05-01' = {
  name: toLower('${take(name, 8)}files${take(suffix, 8)}')
  location: location
  sku: { name: 'Standard_LRS' }
  kind: 'StorageV2'
  properties: {
    minimumTlsVersion: 'TLS1_2'
    allowBlobPublicAccess: false
  }
}

resource share 'Microsoft.Storage/storageAccounts/fileServices/shares@2023-05-01' = {
  name: '${storage.name}/default/uploads'
  properties: { shareQuota: 5 }
}

resource envStorage 'Microsoft.App/managedEnvironments/storages@2024-03-01' = {
  parent: env
  name: 'uploads'
  properties: {
    azureFile: {
      accountName: storage.name
      accountKey: storage.listKeys().keys[0].value
      shareName: 'uploads'
      accessMode: 'ReadWrite'
    }
  }
  dependsOn: [share]
}

var generatedUrl = 'https://${name}.${env.properties.defaultDomain}'
var url = empty(siteUrl) ? generatedUrl : siteUrl
var dbHost = '${pg.name}.postgres.database.azure.com'
var registries = privateImage ? [{ server: registryServer, username: registryUser, passwordSecretRef: 'registry-password' }] : []
var registrySecrets = privateImage ? [{ name: 'registry-password', value: registryPassword }] : []

resource app 'Microsoft.App/containerApps@2024-03-01' = {
  name: name
  location: location
  properties: {
    managedEnvironmentId: env.id
    configuration: {
      ingress: { external: true, targetPort: 3000, transport: 'auto', allowInsecure: false }
      registries: registries
      secrets: concat([
        { name: 'app-secret', value: appSecret }
        { name: 'db-owner-password', value: dbOwnerPassword }
        { name: 'db-app-password', value: dbAppPassword }
      ], registrySecrets)
    }
    template: {
      containers: [
        {
          name: 'tech-radar'
          image: image
          resources: { cpu: json('1.0'), memory: '2Gi' }
          env: [
            { name: 'SITE_URL', value: url }
            { name: 'RADAR_PLATFORM', value: 'aca' }
            { name: 'DB_HOST', value: dbHost }
            { name: 'DB_NAME', value: 'radar' }
            { name: 'DB_OWNER_USER', value: pgAdmin }
            { name: 'DATABASE_SSL', value: 'require' }
            { name: 'APP_SECRET', secretRef: 'app-secret' }
            { name: 'DB_OWNER_PASSWORD', secretRef: 'db-owner-password' }
            { name: 'DB_APP_PASSWORD', secretRef: 'db-app-password' }
            { name: 'TRUST_PROXY_HOPS', value: '1' }
          ]
          volumeMounts: [{ volumeName: 'uploads', mountPath: '/data/storage' }]
          probes: [
            { type: 'Liveness', httpGet: { path: '/_selfhost/v1/health', port: 3000 }, periodSeconds: 30 }
            { type: 'Readiness', httpGet: { path: '/_selfhost/v1/health', port: 3000 }, periodSeconds: 10 }
            { type: 'Startup', httpGet: { path: '/_selfhost/v1/health', port: 3000 }, periodSeconds: 10, failureThreshold: 30 }
          ]
        }
      ]
      scale: { minReplicas: 1, maxReplicas: maxReplicas }
      volumes: [
        {
          name: 'uploads'
          storageType: 'AzureFile'
          storageName: envStorage.name
          mountOptions: 'uid=1000,gid=0,dir_mode=0775,file_mode=0664'
        }
      ]
    }
  }
  dependsOn: [pgDb, pgAzure]
}

// Scheduled jobs: one small replica calls each job on the site when it is due (the job list and
// times are in selfhost/scripts/jobs.mjs, as on Docker and Kubernetes).
resource jobs 'Microsoft.App/containerApps@2024-03-01' = {
  name: '${name}-jobs'
  location: location
  properties: {
    managedEnvironmentId: env.id
    configuration: {
      registries: registries
      secrets: concat([{ name: 'app-secret', value: appSecret }], registrySecrets)
    }
    template: {
      containers: [
        {
          name: 'jobs'
          image: image
          command: ['node', 'selfhost/scripts/cron.mjs']
          resources: { cpu: json('0.25'), memory: '0.5Gi' }
          env: [
            { name: 'JOB_BASE_URL', value: generatedUrl }
            { name: 'APP_SECRET', secretRef: 'app-secret' }
          ]
        }
      ]
      scale: { minReplicas: 1, maxReplicas: 1 }
    }
  }
  dependsOn: [app]
}

@description('The site: /setup creates the first administrator; then sign in at /auth.')
output url string = url
output postgresServer string = dbHost
@description('Prints the one-time setup code for <url>/setup (Azure CLI or Cloud Shell).')
output setupCode string = 'az containerapp exec -g ${resourceGroup().name} -n ${name} --command "node selfhost/scripts/setup-code.mjs"'
