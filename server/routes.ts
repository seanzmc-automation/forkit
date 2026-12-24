import type { Express, Request, Response } from "express";
import { createServer, type Server } from "node:http";
import type { Deck, Dish, Meal, SampleReason, SessionMode } from "../lib/food-data";
import { COOK_IN_DECK_SIZE, DECKS, drawRecipeDeck, MEALS, RECIPES, shuffleDishes } from "../lib/food-data";
import { recipeCardFor, recipesKnown } from "./recipe-text";
import {
  clientIpFromIncoming,
  failedLookupLimiter,
  isValidCoords,
  MAX_ACTIVE_SESSIONS,
  recipeSafetyLimiter,
  sessionCreateLimiter,
} from "./limits";
import { dealDeck, mealTime, wholeDeck } from "./matching";
import { fetchNearbyRestaurants, logIntegrations, MAX_RADIUS_METERS } from "./places";
import {
  canReopenPersonalMatch,
  cleanupStaleSessions,
  dropEmptiestSession,
  generateCode,
  getPublicSessionSummary,
  getSessionState,
  isValidReconnectToken,
  leaveSession,
  ownsSeat,
  rememberPlaces,
  rememberRecipes,
  sessions,
  type Session,
} from "./sessions";
import { selectedRecipes } from "../shared/recipe-selection";
import { RECIPE_TERMS } from "../shared/recipe-safety";
import { blockKey, publisherKey, RecipeModeration, unsafeRecipe } from "./recipe-moderation";
import { registerRecipeReview } from "./recipe-review";
import { validGroupSize } from "../shared/voting";
import { encodeDeck } from "../shared/menu-deck";
import { normalizeRoomCode } from "../shared/room-code";
import { resolvePublicOrigin, type PublicOrigin } from "./origin";
import { countRoom, openGrowth, purgeGrowth } from "./growth";
import { registerGrowth } from "./growth-page";
import { attachWebSocket } from "./ws";

export async function registerRoutes(
  app: Express,
  options?: { allowedOrigins?: ReadonlySet<string>; env?: Record<string, string | undefined>; publicOrigin?: PublicOrigin }
): Promise<Server> {
  logIntegrations();

  const env = options?.env ?? process.env;
  const publicOrigin = options?.publicOrigin ?? resolvePublicOrigin(env);
  const httpServer = createServer(app);
  const file = env.RECIPE_MODERATION_DB;
  let moderation: RecipeModeration | undefined;
  if (file) {
    try {
      moderation = new RecipeModeration(file);
    } catch {
      console.error("Recipe moderation unavailable. Personal sharing is paused.");
    }
  }
  attachWebSocket(httpServer, { ...options, publicOrigin, moderation });

  if (moderation) {
    const store = moderation;
    const sweep = setInterval(() => {
      try {
        store.purge();
        for (const [code, room] of sessions) {
          if (!room.recipeAuthor || !store.banned(room.recipeAuthor)) continue;
          sessions.delete(code);
          for (const member of room.members.values()) {
            clearTimeout(member.awayTimer);
            member.ws.send(JSON.stringify({ type: "error", message: "Session not found" }));
            member.ws.close();
          }
        }
      } catch {
        console.error("Recipe moderation cleanup failed.");
      }
    }, 60_000);
    sweep.unref();
    httpServer.once("close", () => { clearInterval(sweep); store.close(); });
  }

  const growth = openGrowth(env);
  if (growth) {
    const sweep = setInterval(purgeGrowth, 60 * 60_000);
    sweep.unref();
    httpServer.once("close", () => {
      clearInterval(sweep);
      growth.close();
    });
  }
  const owner = registerRecipeReview(app, moderation, env, !!growth);
  registerGrowth(app, growth, owner, env, publicOrigin);

  setInterval(cleanupStaleSessions, 300000).unref();

  app.get("/api/health", (_req, res) => {
    res.json({
      status: "ok",
      recipeModeration: !!moderation,
      recipeCount: RECIPES.length,
      minAppVersion: env.MIN_APP_VERSION?.trim() || null,
      latestAppVersion: env.LATEST_APP_VERSION?.trim() || null,
      origin: publicOrigin.origin,
      sessions: sessions.size,
      uptime: Math.round(process.uptime()),
      // Set by Railway for deploys from GitHub. The verify-deploy workflow
      // compares it with main so a stalled deploy can't go unnoticed.
      commit: process.env.RAILWAY_GIT_COMMIT_SHA || null,
    });
  });

  app.post("/api/sessions", async (req, res) => {
    const clientIp = clientIpFromIncoming(req);
    if (!sessionCreateLimiter.allow(clientIp)) {
      return res
        .status(429)
        .json({ error: "Too many rooms created. Please wait a moment and try again." });
    }
    if (sessions.size >= MAX_ACTIVE_SESSIONS) {
      cleanupStaleSessions();
      if (sessions.size >= MAX_ACTIVE_SESSIONS) dropEmptiestSession();
      if (sessions.size >= MAX_ACTIVE_SESSIONS) {
        return res.status(503).json({ error: "Server is busy. Please try again in a moment." });
      }
    }

    const {
      lat,
      lng,
      radius,
      mode: reqMode,
      meal: reqMeal,
      deck: reqDeck,
      day,
      minutes,
      swipeFirst,
      recipeOrder,
      recipeSelection,
      expectedCount,
    } = req.body || {};
    if (expectedCount != null && !validGroupSize(expectedCount)) {
      return res.status(400).json({ error: "Invalid group size." });
    }
    const mode: SessionMode = reqMode === "cook-in" ? "cook-in" : "dine-out";
    // Older app builds send no meal: they get dinner, as before.
    const meal: Meal = MEALS.includes(reqMeal) ? reqMeal : "dinner";
    // Older app builds send no deck: they deal by place, as before.
    const deck: Deck = DECKS.includes(reqDeck) ? reqDeck : "places";
    // The client's local weekday and minute of the day, to check opening
    // hours against. Without them no place is left out for being closed.
    const when =
      Number.isInteger(day) &&
      day >= 0 &&
      day < 7 &&
      Number.isInteger(minutes) &&
      minutes >= 0 &&
      minutes < 24 * 60
        ? mealTime(meal, day, minutes)
        : null;
    let dishes: Dish[];
    let sample: SampleReason | undefined;
    let search: Session["search"];
    let recipeAuthor: string | undefined;

    if (recipeSelection !== undefined) {
      const selected = selectedRecipes(recipeSelection, req.body.sharePersonalRecipes === true);
      if (!selected || recipeOrder !== undefined || mode !== "cook-in" || swipeFirst !== true) {
        return res.status(400).json({ error: "This shortlist cannot be shared." });
      }
      if (selected.some(dish => dish.notes)) {
        recipeAuthor = publisherKey(req.body.recipePublisher);
        if (!recipeAuthor || req.body.recipeTerms !== RECIPE_TERMS)
          return res.status(400).json({ error: "Update ForkIt and accept the recipe sharing rules first." });
        if (!moderation) return res.status(503).json({ error: "Personal recipe sharing is paused." });
        if (moderation.banned(recipeAuthor))
          return res.status(403).json({ error: "Personal recipe sharing is disabled for this device." });
        for (const recipe of selected) {
          const part = unsafeRecipe(recipe);
          if (part) return res.status(422).json({
            error: `Remove unsafe language, links or contact details before sharing. Check ${part} of “${recipe.name}”.`,
          });
        }
      }
      dishes = selected;
    } else if (mode === "cook-in") {
      // Recipes we pick are ones the creator's app can open.
      const bank = RECIPES.slice(0, recipesKnown(req.body?.recipeCount));
      if (swipeFirst === true && recipeOrder !== undefined) {
        // Keep this device's existing deck order against the full bank; names,
        // photos and recipe contents always come from our catalog.
        const byId = new Map(RECIPES.map((dish) => [dish.id, dish]));
        if (
          !Array.isArray(recipeOrder) ||
          !recipeOrder.length ||
          recipeOrder.length > RECIPES.length ||
          recipeOrder.some((id) => typeof id !== "string" || !byId.has(id)) ||
          new Set(recipeOrder).size !== recipeOrder.length
        ) {
          return res.status(400).json({ error: "This recipe deck cannot be shared." });
        }
        const ordered = recipeOrder.map((id) => byId.get(id)!);
        const included = new Set(ordered.map((dish) => dish.id));
        const fillCount = Math.max(0, COOK_IN_DECK_SIZE - ordered.length);
        dishes = fillCount
          ? [...ordered, ...drawRecipeDeck(bank.filter((dish) => !included.has(dish.id)), fillCount)]
          : ordered;
      } else {
        dishes = drawRecipeDeck(bank);
      }
      console.log(`Created cook-in session with ${dishes.length} recipes`);
    } else if (lat !== undefined || lng !== undefined) {
      if (!isValidCoords(lat, lng)) {
        return res.status(400).json({ error: "Invalid location coordinates." });
      }
      if (radius !== undefined && (!Number.isFinite(radius) || radius <= 0)) {
        return res.status(400).json({ error: "Invalid search radius." });
      }
      if (Number.isFinite(radius) && radius > 0) {
        const radiusMeters = Math.min(Math.max(radius, 500), MAX_RADIUS_METERS);
        ({ dishes, sample } = await fetchNearbyRestaurants(
          lat,
          lng,
          radiusMeters,
          meal,
          when,
          undefined,
          clientIp
        ));
        if (!sample) search = { lat, lng, radius: radiusMeters, meal, when };
      } else {
        dishes = shuffleDishes(meal);
        sample = "no-location";
      }
    } else {
      dishes = shuffleDishes(meal);
      sample = req.body?.examples === true ? "examples" : "no-location";
    }
    if (mode === "dine-out") dishes = dealDeck(dishes, deck);

    let code = generateCode();
    while (sessions.has(code)) code = generateCode();
    const session: Session = {
      code,
      hostId: "",
      expectedCount: expectedCount ?? undefined,
      ...(recipeSelection !== undefined ? { shortlist: true } : {}),
      recipeAuthor,
      members: new Map(),
      dishes,
      status: swipeFirst === true ? "swiping" : "lobby",
      mode,
      meal: mode === "dine-out" ? meal : undefined,
      deck: mode === "dine-out" ? deck : undefined,
      radius:
        mode === "dine-out" && Number.isFinite(radius)
          ? Math.min(Math.max(radius, 500), MAX_RADIUS_METERS)
          : undefined,
      sample,
      createdAt: Date.now(),
      lastActive: Date.now(),
      pushTokens: new Map(),
      memberTokens: new Map(),
      round: 1,
      search,
      seenPlaces: new Set(),
    };
    rememberPlaces(session);
    rememberRecipes(session);

    sessions.set(code, session);
    countRoom(session, "opened");
    res.json(
      swipeFirst === true
        ? {
            code,
            session: getSessionState(session),
            dishes: encodeDeck(
              dishes.map((dish) => recipeCardFor(dish, recipesKnown(req.body?.recipeCount))),
              req.body?.supportsMenuDeck === true
            ),
            inviteOrigin: publicOrigin.origin,
          }
        : { code, mode, dishCount: dishes.length }
    );
  });

  function handleSessionLookup(req: Request, res: Response, rawCode: unknown, rejectMalformed: boolean) {
    res.set("Cache-Control", "no-store");
    const clientIp = clientIpFromIncoming(req);
    if (!failedLookupLimiter.canAllow(clientIp)) {
      return res
        .status(429)
        .json({ error: "Too many failed room lookups. Please wait a moment and try again." });
    }
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      failedLookupLimiter.record(clientIp);
      return res
        .status(rejectMalformed ? 400 : 404)
        .json({ error: rejectMalformed ? "Invalid room code" : "Session not found" });
    }
    const session = sessions.get(code);
    if (!session) {
      failedLookupLimiter.record(clientIp);
      return res.status(404).json({ error: "Session not found" });
    }
    // The invite page says so. The app looks rooms up here too.
    if (req.body?.invite === true && session.status !== "matched") countRoom(session, "invite");
    return res.json(getPublicSessionSummary(session));
  }

  app.post("/api/sessions/recipe-safety", (req, res) => {
    res.set("Cache-Control", "no-store");
    const ip = clientIpFromIncoming(req);
    if (!recipeSafetyLimiter.allow(ip) || !failedLookupLimiter.canAllow(ip)) return res.sendStatus(429);
    const { code: rawCode, userId, reconnectToken, action, dishId, reason } = req.body ?? {};
    const code = normalizeRoomCode(rawCode);
    if (!code) return res.sendStatus(400);
    const room = sessions.get(code);
    if (!room?.recipeAuthor || typeof userId !== "string" ||
        !canReopenPersonalMatch(room, userId, reconnectToken)) {
      failedLookupLimiter.record(ip);
      return res.sendStatus(403);
    }
    if (action === "block") return res.json({ blockKey: blockKey(room.recipeAuthor) });
    const dish = wholeDeck(room).find(d => d.id === dishId);
    if (!moderation) return res.sendStatus(503);
    if (action !== "report" || !dish || !moderation.report(room.recipeAuthor, dish, reason))
      return res.sendStatus(400);
    return res.json({ ok: true });
  });

  function handleSessionLeave(req: Request, res: Response, rawCode: unknown, rejectMalformed: boolean) {
    res.set("Cache-Control", "no-store");
    const clientIp = clientIpFromIncoming(req);
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const { userId, reconnectToken } = body as { userId?: unknown; reconnectToken?: unknown };
    const code = normalizeRoomCode(rawCode);
    const session = code ? sessions.get(code) : undefined;

    // Someone else's failed lookups on a shared network must not keep a
    // member in the room. Their own credential proves this is not a guess.
    if (session && typeof userId === "string" && ownsSeat(session, userId, reconnectToken)) {
      leaveSession(session, userId);
      return res.json({ ok: true });
    }
    if (!failedLookupLimiter.canAllow(clientIp)) {
      return res
        .status(429)
        .json({ error: "Too many failed room lookups. Please wait a moment and try again." });
    }

    if (
      typeof userId !== "string" ||
      userId.length === 0 ||
      userId.length > 64 ||
      !isValidReconnectToken(reconnectToken)
    ) {
      return res.status(400).json({ error: "Invalid leave credentials" });
    }

    if (!code) {
      if (!rejectMalformed) failedLookupLimiter.record(clientIp);
      return res
        .status(rejectMalformed ? 400 : 404)
        .json({ error: rejectMalformed ? "Invalid room code" : "Session not found" });
    }
    failedLookupLimiter.record(clientIp);
    return session
      ? res.status(403).json({ error: "Unable to verify member" })
      : res.status(404).json({ error: "Session not found" });
  }

  app.post("/api/sessions/lookup", (req, res) => {
    const rawCode = req.body && typeof req.body === "object" ? (req.body as { code?: unknown }).code : undefined;
    return handleSessionLookup(req, res, rawCode, true);
  });

  app.get("/api/sessions/:code", (req, res) => {
    return handleSessionLookup(req, res, req.params.code, false);
  });

  app.post("/api/sessions/leave", (req, res) => {
    const rawCode = req.body && typeof req.body === "object" ? (req.body as { code?: unknown }).code : undefined;
    return handleSessionLeave(req, res, rawCode, true);
  });

  app.post("/api/sessions/:code/leave", (req, res) => {
    return handleSessionLeave(req, res, req.params.code, false);
  });

  return httpServer;
}
