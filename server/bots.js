'use strict';
// Боты мессенджера: встроенный тестовый бот (эхо-бот) и очередь обновлений для внешних ботов.
// Бот — это пользователь с флагом is_bot и записью в таблице bots.

const crypto = require('node:crypto');
const { normalizeScenario, parseScenario, evalCondition, formatBotText } = require('./bot-scenario');

const BUILTIN_USERNAME = 'echobot';
const BUILTIN_FALLBACK_USERNAME = 'mm_echobot';
const BUILTIN_BOT = {
  username: BUILTIN_USERNAME,
  name: 'Эхо-бот',
  description: 'Встроенный тестовый бот: повторяет ваши сообщения и отвечает на команды /start и /help'
};

function hashToken(token) { return crypto.createHash('sha256').update(String(token)).digest('hex'); }
function newToken() { return 'mmbot_' + crypto.randomBytes(24).toString('hex'); }

function previewText(message) {
  const a = message && message.attachment;
  const t = String((message && message.text) || '').replace(/\s+/g, ' ').trim();
  let att = '';
  if (a) att = a.kind === 'image' ? 'Фото' : a.kind === 'video' ? 'Видео' : a.kind === 'sticker' ? 'Стикер' : 'Файл: ' + (a.name || '');
  const body = t && att ? t + ' · ' + att : (t || att || 'Новое сообщение');
  return body.length > 180 ? body.slice(0, 179) + '…' : body;
}

function builtinReply(message) {
  const text = String((message && message.text) || '').trim();
  const a = message && message.attachment;
  const cmd = text.split(/\s+/)[0].toLowerCase();
  if (cmd === '/start') return 'Привет! Я Эхо-бот — встроенный тестовый бот Modern messenger. Напишите что-нибудь, и я повторю это сообщение. Команда /help покажет подсказку.';
  if (cmd === '/help') return 'Доступные команды:\n/start — приветствие\n/help — эта справка\nЛюбое другое сообщение или вложение я верну обратно.';
  const parts = [];
  if (text) parts.push('Вы написали: ' + text);
  if (a) {
    const label = a.kind === 'image' ? 'фото' : a.kind === 'video' ? 'видео' : a.kind === 'sticker' ? 'стикер' : 'файл';
    parts.push('Вы отправили ' + label + ' «' + (a.name || '') + '»' + (a.cloudId ? ' (облачное вложение, id ' + a.cloudId + ')' : ' (P2P)'));
  }
  return parts.join('\n') || 'Привет! Напишите сообщение или отправьте файл.';
}

function createBots({ db, repo, hub, deliverPush }) {
  let builtinPromise = null;

  async function ensureBuiltin() {
    if (builtinPromise) return builtinPromise;
    builtinPromise = (async () => {
      const existing = await repo.findBotByUsername(BUILTIN_USERNAME);
      if (existing) return existing;
      let username = BUILTIN_USERNAME;
      if (await repo.findByUsername(username)) username = BUILTIN_FALLBACK_USERNAME;
      if (await repo.findByUsername(username)) return null;
      const token = newToken();
      try {
        return await repo.createBot({
          ownerId: null, username, displayName: BUILTIN_BOT.name, description: BUILTIN_BOT.description,
          tokenHash: hashToken(token), tokenPrefix: token.slice(0, 9), builtin: true
        });
      } catch (err) {
        if (err && err.code === '23505') {
          return (await repo.findBotByUsername(username)) || (await repo.findBotByUsername(BUILTIN_USERNAME));
        }
        throw err;
      }
    })();
    try { return await builtinPromise; }
    catch (err) { builtinPromise = null; console.error('[bots] не удалось создать встроенного бота:', (err && err.message) || err); return null; }
  }

  async function broadcastMessage(chatId, message, displayTitle, senderId) {
    const ids = await repo.memberIds(chatId);
    for (const uid of ids) {
      const chat = await repo.chatPayloadFor(chatId, uid);
      if (chat) hub.broadcastToUsers([uid], { type: 'message:new', chatId, message, chat });
    }
    if (deliverPush) {
      void deliverPush(ids, {
        kind: 'chat', chatId, tag: 'chat-' + chatId,
        title: displayTitle || 'Бот', body: previewText(message), senderId: senderId || 0
      });
    }
    return ids;
  }

  async function sendAsBot(bot, chatId, text, attachment, buttons) {
    const message = await repo.insertMessage(chatId, bot.userId, text, attachment || null, buttons || null);
    await broadcastMessage(chatId, message, bot.name, bot.userId);
    return message;
  }

  async function handleBuiltin(bot, chatId, message) {
    const reply = builtinReply(message);
    await sendAsBot(bot, chatId, reply, null);
  }

  function scenarioOf(bot) {
    if (!bot || !bot.scenario) return null;
    const raw = parseScenario(bot.scenario);
    const checked = normalizeScenario(raw);
    return checked.ok && checked.scenario.enabled && checked.scenario.steps.length ? checked.scenario : null;
  }

  // Конструктор ботов: сценарий выполняется в личном чате с ботом.
  // Шаги: start → message (с кнопками или без) → question → condition → goto → stop.
  async function runScenario(bot, chatId, message, chatInfo) {
    if (!chatInfo || chatInfo.kind !== 'direct') return;
    const scenario = scenarioOf(bot);
    if (!scenario) return;
    const byId = new Map(scenario.steps.map((step) => [step.id, step]));
    const userId = message.senderId;
    const text = String(message.text || '').trim();
    const cmd = text.split(/\s+/)[0].toLowerCase();
    let session = null;
    try { session = await repo.getBotSession(bot.id, userId, chatId); } catch (_) { session = null; }
    let vars = session ? Object.assign({}, session.vars || {}) : {};
    let currentId = '';
    let pendingStep = null;

    if (cmd === '/start' || !session || !byId.has(session.stepId)) {
      if (session) { try { await repo.deleteBotSession(bot.id, userId, chatId); } catch (_) { /* не критично */ } }
      vars = {};
      currentId = scenario.startStepId || '';
    } else {
      pendingStep = byId.get(session.stepId) || null;
      if (pendingStep && pendingStep.type === 'question') {
        vars[pendingStep.variable || 'answer'] = text;
        currentId = pendingStep.next || '';
      } else if (pendingStep && pendingStep.type === 'message' && Array.isArray(pendingStep.buttons) && pendingStep.buttons.length) {
        const hit = pendingStep.buttons.find((button) => String(button.text || '').trim().toLowerCase() === text.toLowerCase());
        if (hit) {
          currentId = hit.next || '';
        } else {
          // Пользователь написал текст вместо кнопки — ещё раз показываем варианты.
          await sendAsBot(bot, chatId, formatBotText(pendingStep.text || '', vars), null, pendingStep.buttons.map((button) => ({ text: formatBotText(button.text, vars) })));
          await repo.saveBotSession(bot.id, userId, chatId, pendingStep.id, vars);
          return;
        }
      } else {
        currentId = pendingStep && pendingStep.next ? pendingStep.next : '';
      }
    }

    let guard = 0;
    while (currentId && guard++ < 40) {
      const step = byId.get(currentId);
      if (!step) break;
      if (step.type === 'stop') {
        await repo.deleteBotSession(bot.id, userId, chatId);
        return;
      }
      if (step.type === 'start') {
        if (!step.next || step.next === step.id) break;
        currentId = step.next;
        continue;
      }
      if (step.type === 'goto') {
        if (!step.next || step.next === step.id) break;
        currentId = step.next;
        continue;
      }
      if (step.type === 'condition') {
        const ok = evalCondition(step, vars);
        currentId = ok ? (step.yes || '') : (step.no || '');
        continue;
      }
      if (step.type === 'question') {
        await sendAsBot(bot, chatId, formatBotText(step.text || '', vars), null);
        await repo.saveBotSession(bot.id, userId, chatId, step.id, vars);
        return;
      }
      if (step.type === 'message') {
        const buttons = Array.isArray(step.buttons) ? step.buttons : [];
        await sendAsBot(bot, chatId, formatBotText(step.text || '', vars), null, buttons.length ? buttons.map((button) => ({ text: formatBotText(button.text, vars) })) : null);
        if (buttons.length) {
          await repo.saveBotSession(bot.id, userId, chatId, step.id, vars);
          return;
        }
        if (!step.next) {
          await repo.deleteBotSession(bot.id, userId, chatId);
          return;
        }
        currentId = step.next;
        continue;
      }
      break;
    }
    await repo.deleteBotSession(bot.id, userId, chatId);
  }

  // Вызывается после сохранения нового сообщения в чате. Сообщения самих ботов ботов не запускают.
  async function onChatMessage(chatId, message) {
    if (!message || !message.senderId) return;
    const senderBot = await repo.findBotByUserId(message.senderId);
    if (senderBot) return;
    let bots = await repo.chatBotMembers(chatId);
    if (!bots.length) return;
    const hasBuiltin = bots.some((b) => b.builtin);
    if (hasBuiltin && !builtinPromise) await ensureBuiltin();
    bots = await repo.chatBotMembers(chatId);
    if (!bots.length) return;
    const chatInfo = await repo.getChatInfo(chatId);
    for (const bot of bots) {
      if (bot.builtin) {
        try { await handleBuiltin(bot, chatId, message); }
        catch (err) { console.error('[bots] ошибка встроенного бота:', (err && err.message) || err); }
        continue;
      }
      const payload = {
        message: {
          message_id: message.id,
          chat: { id: chatId, kind: chatInfo ? chatInfo.kind : 'direct', title: chatInfo ? chatInfo.title : null },
          from: { id: message.senderId, username: (message.sender && message.sender.username) || '', displayName: (message.sender && message.sender.displayName) || '' },
          text: message.text || '',
          attachment: message.attachment || null,
          date: Math.floor((Date.parse(message.createdAt) || Date.now()) / 1000)
        }
      };
      await repo.enqueueBotUpdate(bot.id, payload);
      // Очередь не должна расти бесконечно: держим не больше 200 последних обновлений и не старше 7 дней.
      if (repo.cleanupBotUpdates) await repo.cleanupBotUpdates(bot.id).catch(() => {});
      try { await runScenario(bot, chatId, message, chatInfo); }
      catch (err) { console.error('[bots] ошибка сценария бота:', (err && err.message) || err); }
    }
  }

  return { ensureBuiltin, onChatMessage, sendAsBot, broadcastMessage, previewText };
}

module.exports = { createBots, hashToken, newToken, builtinReply, BUILTIN_BOT };
