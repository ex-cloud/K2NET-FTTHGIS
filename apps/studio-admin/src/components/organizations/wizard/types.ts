export type PlanType = "FREE" | "STARTER" | "PRO" | "ENTERPRISE";

export interface PlanSpec {
  name: string;
  badge: string;
  price: string;
  olts: number;
  odps: number;
  storageGb: number;
  sla: string;
  features: string[];
}

export const PLAN_SPECS: Record<PlanType, PlanSpec> = {
  FREE: {
    name: "Starter Trial",
    badge: "14 Days Trial",
    price: "Rp 0 (14 Days)",
    olts: 1,
    odps: 50,
    storageGb: 2,
    sla: "99.0% SLA",
    features: ["1 POP & 1 OLT Device", "50 ODP & 10 ODC Nodes", "1 RADIUS NAS & 3 Members", "2 GB MinIO S3 & 100 Subscribers", "500 RPM API & Social Login"],
  },
  STARTER: {
    name: "Starter ISP",
    badge: "Commercial Mini",
    price: "Rp 990,000/mo",
    olts: 3,
    odps: 300,
    storageGb: 15,
    sla: "99.0% SLA",
    features: ["3 POPs & 3 OLT Devices", "300 ODP & 50 ODC Nodes", "3 RADIUS NAS & 10 Members", "15 GB MinIO S3 & 500 Subscribers", "2,000 RPM API & Social Login"],
  },
  PRO: {
    name: "Professional",
    badge: "Popular / Best Value",
    price: "Rp 2,500,000/mo",
    olts: 12,
    odps: 2500,
    storageGb: 100,
    sla: "99.5% SLA",
    features: ["15 POPs & 12 OLT Devices", "2,500 ODP & 500 ODC Nodes", "15 RADIUS NAS & 35 Members", "100 GB MinIO S3 & 5,000 Subscribers", "8,000 RPM API & SNMP Poller", "GIS CAD Studio Pro & QGIS Sync", "ISP Billing & RADIUS AAA"],
  },
  ENTERPRISE: {
    name: "Enterprise Core",
    badge: "Maximum SLA",
    price: "Rp 12,500,000/mo",
    olts: 60,
    odps: 12000,
    storageGb: 500,
    sla: "99.9% SLA",
    features: ["100 POPs & 60 OLT Devices", "12,000 ODP & 2,000 ODC Nodes", "100 RADIUS NAS & 200 Members", "500 GB MinIO S3 & 25,000 Subscribers", "30,000 RPM API & AI Copilot", "Enterprise SAML/OIDC SSO & Custom Domain", "IoT ODC Guard, ACS TR-069 & BGP SLA"],
  },
};

export interface WizardFormData {
  // Step 1: Identity & Domains
  name: string;
  slug: string;
  slugMode?: "random" | "custom";
  customDomain: string;
  description: string;
  website: string;
  address: string;

  // Step 2: Plan & Quotas
  plan: PlanType;

  // Step 3: Network & VPN Integration
  wireguardIp: string;
  popGateway: string;
  ldapEnabled: boolean;
  ldapUrl: string;
  ldapBaseDn: string;
  ldapBindDn: string;
  ldapBindPassword: string;

  // Step 4: Admin PIC & Keycloak Setup
  picName: string;
  picJobTitle: string;
  adminPhone: string;
  adminEmail: string;
  adminUsername: string;
}

export const INITIAL_FORM_DATA: WizardFormData = {
  name: "",
  slug: "",
  slugMode: "custom",
  customDomain: "",
  description: "",
  website: "",
  address: "",
  plan: "PRO",
  wireguardIp: "100.110.205.10",
  popGateway: "POP-ID-CGK-01",
  ldapEnabled: false,
  ldapUrl: "",
  ldapBaseDn: "",
  ldapBindDn: "",
  ldapBindPassword: "",
  picName: "",
  picJobTitle: "Direktur Operasional",
  adminPhone: "",
  adminEmail: "",
  adminUsername: "",
};

export interface ProvisioningStageInfo {
  id: number;
  label: string;
  detail: string;
}

export const PROVISIONING_STAGES: ProvisioningStageInfo[] = [
  { id: 1, label: "Validate Configuration & Subdomain", detail: "Checking slug uniqueness and system authorization..." },
  { id: 2, label: "Initialize Database & PostGIS", detail: "Creating organization profile and provisioning isolated data schema..." },
  { id: 3, label: "Setup Keycloak 26 Security Realm", detail: "Generating isolated realm, OIDC client, and auth protocols..." },
  { id: 4, label: "Register Technical PIC Admin", detail: "Registering technical administrator and binding master access..." },
  { id: 5, label: "Finalize Workspace & Audit Trail", detail: "Completing metadata sync and preparing tenant portal..." },
];

