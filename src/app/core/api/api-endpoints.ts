export const API_ENDPOINTS = {
  auth: {
    login: '/auth/login',
    register: '/auth/register',
    logout: '/auth/logout',
    refresh: '/auth/refresh',
    forgotPassword: '/auth/forgot-password'
  },
  alerts: {
    list: '/alerts',
    detail: (id: string) => `/alerts/${id}`
  },
  coerScraper: {
    sync: '/coer-scraper/test-coer'
  },
  map: {
    shelters: '/map/shelters',
    shelter: (id: string) => `/map/shelters/${id}`,
    blockedRoads: '/map/blocked-roads',
    allBlockedRoads: '/map/blocked-roads/all',
    blockedRoad: (id: string) => `/map/blocked-roads/${id}`,
    floodZones: '/map/flood-zones',
    floodZone: (id: string) => `/map/flood-zones/${id}`,
    incidents: '/incidents'
  },
  volunteers: {
    register: '/volunteers',
    list: '/volunteers',
    me: '/volunteers/me',
    status: (id: string) => `/volunteers/${id}/status`,
    detail: (id: string) => `/volunteers/${id}`,
    coordinator: (id: string) => `/volunteers/${id}/coordinator`
  },
  zones: {
    list: '/zones',
    admin: '/zones/admin',
    create: '/zones',
    detail: (id: string) => `/zones/${id}`
  },
  missions: {
    admin: '/missions/admin',
    create: '/missions',
    detail: (id: string) => `/missions/${id}`,
    myZone: '/missions/my-zone',
    myApplications: '/missions/my-applications',
    apply: (id: string) => `/missions/${id}/apply`,
    applications: (id: string) => `/missions/${id}/applications`,
    reviewApplication: (id: string) => `/missions/applications/${id}`
  },
  publications: {
    create: '/publications',
    admin: '/publications/admin',
    proposals: '/publications/proposals',
    myProposals: '/publications/my-proposals',
    myZone: '/publications/my-zone',
    detail: (id: string) => `/publications/${id}`,
    review: (id: string) => `/publications/${id}/review`
  },
  inventory: {
    list: '/inventory',
    create: '/inventory',
    detail: (id: string) => `/inventory/${id}`
  },
  metrics: {
    summary: '/metrics/summary'
  },
  citizenIncidents: {
    base: '/citizen-incidents',
    review: (id: string) => `/citizen-incidents/${id}/review`
  },
  incidents: {
    admin: '/incidents/admin',
    update: (id: string) => `/incidents/${id}`,
    remove: (id: string) => `/incidents/${id}`,
    falseReport: (id: string) => `/incidents/${id}/false-report`,
    helpRequestStatus: '/incidents/help-request-status'
  },
  resources: {
    stock: '/resources/stock',
    goals: '/resources/goals'
  },
  profile: {
    me: '/users/me'
  },
  tickets: {
    catalog: '/tickets/catalog',
    create: '/tickets',
    track: (code: string) => `/tickets/track/${encodeURIComponent(code)}`,
    mine: '/tickets/me',
    list: '/tickets',
    detail: (id: string) => `/tickets/${id}`,
    update: (id: string) => `/tickets/${id}`,
    comments: (id: string) => `/tickets/${id}/comments`,
    metrics: '/tickets/metrics',
    export: '/tickets/export'
  },
  weather: {
    current: '/weather/current',
    forecast: '/weather/forecast'
  },
  seismic: {
    recent: '/earthquakes/recent',
    riskPrediction: '/earthquakes/risk-prediction'
  }
} as const;
