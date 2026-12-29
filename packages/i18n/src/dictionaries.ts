import commonId from './locales/id/common.json';
import navId from './locales/id/nav.json';
import billingId from './locales/id/billing.json';
import orgsId from './locales/id/organizations.json';
import securityId from './locales/id/security.json';
import observabilityId from './locales/id/observability.json';
import gisId from './locales/id/gis.json';
import usersId from './locales/id/users.json';
import aiId from './locales/id/ai.json';
import authId from './locales/id/auth.json';
import projectsId from './locales/id/projects.json';
import inventoryId from './locales/id/inventory.json';
import issuesId from './locales/id/issues.json';
import tasksId from './locales/id/tasks.json';
import gatewaysId from './locales/id/gateways.json';
import settingsId from './locales/id/settings.json';
import licenseId from './locales/id/license.json';
import packagesId from './locales/id/packages.json';
import teamId from './locales/id/team.json';
import helpId from './locales/id/help.json';
import workspaceId from './locales/id/workspace.json';
import supportId from './locales/id/support.json';
import modulesId from './locales/id/modules.json';
import fieldOpsId from './locales/id/fieldOps.json';


import commonEn from './locales/en/common.json';
import navEn from './locales/en/nav.json';
import billingEn from './locales/en/billing.json';
import orgsEn from './locales/en/organizations.json';
import securityEn from './locales/en/security.json';
import observabilityEn from './locales/en/observability.json';
import gisEn from './locales/en/gis.json';
import usersEn from './locales/en/users.json';
import aiEn from './locales/en/ai.json';
import authEn from './locales/en/auth.json';
import projectsEn from './locales/en/projects.json';
import inventoryEn from './locales/en/inventory.json';
import issuesEn from './locales/en/issues.json';
import tasksEn from './locales/en/tasks.json';
import gatewaysEn from './locales/en/gateways.json';
import settingsEn from './locales/en/settings.json';
import licenseEn from './locales/en/license.json';
import packagesEn from './locales/en/packages.json';
import teamEn from './locales/en/team.json';
import helpEn from './locales/en/help.json';
import workspaceEn from './locales/en/workspace.json';
import supportEn from './locales/en/support.json';
import modulesEn from './locales/en/modules.json';
import fieldOpsEn from './locales/en/fieldOps.json';


import { SupportedLocale } from './types';

export const dictionaries: Record<SupportedLocale, Record<string, Record<string, any>>> = {
  id: {
    common: commonId,
    nav: navId,
    billing: billingId,
    organizations: orgsId,
    security: securityId,
    observability: observabilityId,
    gis: gisId,
    users: usersId,
    ai: aiId,
    auth: authId,
    projects: projectsId,
    inventory: inventoryId,
    issues: issuesId,
    tasks: tasksId,
    gateways: gatewaysId,
    settings: settingsId,
    license: licenseId,
    packages: packagesId,
    team: teamId,
    help: helpId,
    workspace: workspaceId,
    support: supportId,
    modules: modulesId,
    fieldOps: fieldOpsId,
  },
  en: {
    common: commonEn,
    nav: navEn,
    billing: billingEn,
    organizations: orgsEn,
    security: securityEn,
    observability: observabilityEn,
    gis: gisEn,
    users: usersEn,
    ai: aiEn,
    auth: authEn,
    projects: projectsEn,
    inventory: inventoryEn,
    issues: issuesEn,
    tasks: tasksEn,
    gateways: gatewaysEn,
    settings: settingsEn,
    license: licenseEn,
    packages: packagesEn,
    team: teamEn,
    help: helpEn,
    workspace: workspaceEn,
    support: supportEn,
    modules: modulesEn,
    fieldOps: fieldOpsEn,
  },
};


