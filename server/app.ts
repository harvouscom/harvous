/**
 * Hono application setup.
 *
 * Central app with middleware and route registration.
 * Used by both the dev server (server/dev.ts) and production on Fly (server/fly.ts).
 */

import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { requestId } from 'hono/request-id';
import { clerkAuth } from './middleware/auth';
// CSRF re-enabled 2026-09-04 and ENFORCING in production: the Fly secret
// CSRF_ENFORCE=true was set the same day (verified 2026-11-22 — a POST from an
// unlisted origin gets 403 CSRF_REJECTED). It was disabled from ~2025 after false
// 403s caused by Netlify's proxy duplicating the Origin header; that proxy is gone
// and csrf.ts dedupes comma-joined header values anyway.
//
// Unsetting CSRF_ENFORCE drops back to observe mode (logs `[csrf][observe]`, rejects
// nothing). Grep Fly logs for `[csrf] Rejected` to see what is being refused.
import { csrfProtection } from './middleware/csrf';
import { testSiteDoor } from './test-site';

// Routes
import health from './routes/health';
import childAccounts from './routes/child-accounts';
import navigation from './routes/navigation';
import debug from './routes/debug';
import about from './routes/about';
import og from './routes/og';
import stats from './routes/stats';
import search from './routes/search';
import content from './routes/content';
import threads from './routes/threads';
import notes from './routes/notes';
import notebooks from './routes/notebooks';
import noteTemplates from './routes/note-templates';
import studyThreads from './routes/study-threads';
import verseStickers from './routes/verse-stickers';
import spaces from './routes/spaces';
import user from './routes/user';
import push from './routes/push';
import tagsScripture from './routes/tags-scripture';
import shared from './routes/shared';
import billing from './routes/billing';
import resource from './routes/resource';
import library from './routes/library';
import churchLibrary from './routes/church-library';
import churchSpaceLibrary from './routes/church-space-library';
import churchSpaceChannelLinks from './routes/church-space-channel-links';
import churchLibrarySuggestions from './routes/church-library-suggestions';
import discover from './routes/discover';
import spaceStudySuggestions from './routes/space-study-suggestions';
import inbox from './routes/inbox';
import webhooks from './routes/webhooks';
import sync from './routes/sync';
import migrations from './routes/migrations';
import admin from './routes/admin';
import churches from './routes/churches';
import church from './routes/church';
import churchTeachingPlan from './routes/church-teaching-plan';
import churchSettings from './routes/church-settings';
import churchServiceChoice from './routes/church-service-choice';
import churchApplications from './routes/church-applications';
import churchJoin from './routes/church-join';
import churchTeamInvite from './routes/church-team-invite';
import authRoutes from './routes/auth';
import ownAccountRoutes from './routes/own-account';
import family from './routes/family';
import adminFamilies from './routes/admin-families';
import adminPeople from './routes/admin-people';
import adminEmails from './routes/admin-emails';
import emailEvents from './routes/email-events';
import newsletter from './routes/newsletter';
import churchReview from './routes/church-review';
import churchMinistries from './routes/church-ministries';
import churchContent from './routes/church-content';
import studyPlanLeaderKit from './routes/study-plan-leader-kit';
import churchSpacePlan from './routes/church-space-plan';
import churchEngagement from './routes/church-engagement';
import churchSpaceLeaders from './routes/church-space-leaders';
import churchPublishedMaterial from './routes/church-published-material';
import churchStudyPlanCopy from './routes/church-study-plan-copy';
import churchStudyPlanPublish from './routes/church-study-plan-publish';
import featured from './routes/featured';
import votd from './routes/votd';
import realtime from './routes/realtime';
import test from './routes/test';
import dictionary from './routes/dictionary';
import recall from './routes/recall';
import review from './routes/review';
import studyBible from './routes/study-bible';
import challenges from './routes/challenges';
import searchEvents from './routes/search-events';
import reading from './routes/reading';
import noteVisits from './routes/note-visits';
import studyFeed from './routes/study-feed';
import support from './routes/support';
import diagnostics from './routes/diagnostics';
import statusPublic from './routes/status-public';
import historyWindow from './routes/history-window';
import connector from './connector/mcp-route';
import connectorSettings from './routes/connector-settings';

const app = new Hono();

// The private test site only (docs/TEST_SITE.md). First, and on every path, the Connector's too.
app.use('*', testSiteDoor());

// Global middleware
app.use('/api/*', requestId());
app.use('/api/*', cors());
app.use('/api/*', csrfProtection); // enforcing via CSRF_ENFORCE=true on Fly — see import comment
app.use('/api/*', clerkAuth);

// Default cache headers for GET responses — individual endpoints can override
// by setting Cache-Control before returning. This avoids redundant refetches
// for endpoints that return user-specific data unlikely to change within seconds.
app.use('/api/*', async (c, next) => {
  await next();
  if (c.req.method === 'GET' && !c.res.headers.has('Cache-Control')) {
    c.res.headers.set('Cache-Control', 'private, max-age=30, stale-while-revalidate=60');
  }
});

// Register routes
app.route('/', health);
app.route('/', childAccounts);
app.route('/', navigation);
app.route('/', debug);
app.route('/', about);
app.route('/', og);
app.route('/', stats);
app.route('/', search);
app.route('/', content);
app.route('/', threads);
app.route('/', notes);
app.route('/', notebooks);
app.route('/', noteTemplates);
app.route('/', discover);
app.route('/', studyThreads);
app.route('/', verseStickers);
app.route('/', spaces);
app.route('/', user);
app.route('/', push);
app.route('/', tagsScripture);
app.route('/', shared);
app.route('/', billing);
app.route('/', resource);
app.route('/', library);
app.route('/', churchLibrary);
app.route('/', churchSpaceLibrary);
app.route('/', churchSpaceChannelLinks);
app.route('/', churchLibrarySuggestions);
app.route('/', spaceStudySuggestions);
app.route('/', inbox);
app.route('/', webhooks);
app.route('/', sync);
app.route('/', realtime);
app.route('/', migrations);
app.route('/', admin);
app.route('/', churches);
app.route('/', church);
app.route('/', churchTeachingPlan);
app.route('/', churchSettings);
app.route('/', churchServiceChoice);
app.route('/', churchApplications);
app.route('/', churchJoin);
app.route('/', churchTeamInvite);
app.route('/', authRoutes);
app.route('/', ownAccountRoutes);
app.route('/', family);
app.route('/', adminFamilies);
app.route('/', adminPeople);
app.route('/', adminEmails);
app.route('/', emailEvents);
app.route('/', newsletter);
app.route('/', churchReview);
app.route('/', churchMinistries);
app.route('/', churchContent);
app.route('/', studyPlanLeaderKit);
app.route('/', churchSpacePlan);
app.route('/', churchEngagement);
app.route('/', churchSpaceLeaders);
app.route('/', churchPublishedMaterial);
app.route('/', churchStudyPlanCopy);
app.route('/', churchStudyPlanPublish);
app.route('/', featured);
app.route('/', votd);
app.route('/', test);
app.route('/', dictionary);
app.route('/', recall);
app.route('/', review);
app.route('/', studyBible);
app.route('/', challenges);
app.route('/', searchEvents);
app.route('/', reading);
app.route('/', noteVisits);
app.route('/', studyFeed);
app.route('/', support);
app.route('/', diagnostics);
app.route('/', statusPublic);
app.route('/', historyWindow);
app.route('/', connectorSettings);

// The Connector's MCP endpoint and OAuth discovery — outside /api/*, so none of the global
// middleware above runs on them. Its own auth is Clerk OAuth (server/connector/auth.ts).
app.route('/', connector);

export default app;
