'use strict';
// Визуальный конструктор ботов: проверка и нормализация сценария.

const STEP_TYPES = new Set(['start', 'message', 'question', 'condition', 'goto', 'stop']);
const CONDITION_OPERATORS = new Set(['equals', 'not_equals', 'contains', 'empty', 'not_empty']);
const ID_RE = /^[a-zA-Z0-9_-]{1,32}$/;
const VAR_RE = /^[a-zA-ZА-Яа-яЁё][a-zA-Z0-9А-Яа-яЁё_]{0,31}$/;

function cleanText(value, max) {
  return typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim().slice(0, max) : '';
}

function fail(message) {
  return { ok: false, error: message };
}

function parseScenario(raw) {
  if (raw == null || raw === '') return {};
  if (typeof raw === 'string') {
    try { return JSON.parse(raw); } catch (_) { return null; }
  }
  if (typeof raw === 'object') return raw;
  return null;
}

function normalizeScenario(raw) {
  const input = parseScenario(raw);
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('Некорректный сценарий бота.');
  const rawSteps = input.steps == null ? [] : input.steps;
  if (!Array.isArray(rawSteps)) return fail('Шаги сценария должны быть списком.');
  if (rawSteps.length > 60) return fail('Слишком много шагов: максимум 60.');
  const enabled = input.enabled === true;
  if (enabled && !rawSteps.length) return fail('Чтобы включить бота, добавьте хотя бы один шаг.');

  const steps = [];
  const ids = new Set();
  for (let i = 0; i < rawSteps.length; i++) {
    const src = rawSteps[i];
    if (!src || typeof src !== 'object' || Array.isArray(src)) return fail('Шаг ' + (i + 1) + ': некорректный формат.');
    const id = cleanText(src.id, 32);
    if (!ID_RE.test(id)) return fail('Шаг ' + (i + 1) + ': некорректный идентификатор.');
    if (ids.has(id)) return fail('Шаг «' + id + '» уже существует.');
    ids.add(id);
    const type = String(src.type || '');
    if (!STEP_TYPES.has(type)) return fail('Шаг «' + id + '»: неизвестный тип шага.');
    const next = cleanText(src.next, 32);
    const step = { id, type };
    if (type === 'start') {
      step.next = next;
    } else if (type === 'message') {
      step.text = cleanText(src.text, 2000);
      if (!step.text) return fail('Шаг «' + id + '»: добавьте текст сообщения.');
      if (src.buttons != null && !Array.isArray(src.buttons)) return fail('Шаг «' + id + '»: кнопки должны быть списком.');
      const rawButtons = Array.isArray(src.buttons) ? src.buttons : [];
      if (rawButtons.length > 3) return fail('Шаг «' + id + '»: можно добавить не более 3 кнопок.');
      step.buttons = rawButtons.map((button, bi) => {
        const text = cleanText(button && button.text, 60);
        if (!text) return null;
        return { text, next: cleanText(button && button.next, 32) };
      }).filter(Boolean);
      if (step.buttons.length !== rawButtons.length) return fail('Шаг «' + id + '»: у каждой кнопки должен быть текст.');
      step.next = next;
    } else if (type === 'question') {
      step.text = cleanText(src.text, 1000);
      if (!step.text) return fail('Шаг «' + id + '»: добавьте текст вопроса.');
      step.variable = cleanText(src.variable, 32) || 'answer';
      if (!VAR_RE.test(step.variable)) return fail('Шаг «' + id + '»: имя переменной — буквы, цифры и _, до 32 символов.');
      step.next = next;
    } else if (type === 'condition') {
      step.variable = cleanText(src.variable, 32);
      if (!VAR_RE.test(step.variable)) return fail('Шаг «' + id + '»: укажите переменную для условия.');
      step.operator = CONDITION_OPERATORS.has(src.operator) ? src.operator : 'equals';
      step.value = cleanText(src.value, 200);
      step.yes = cleanText(src.yes, 32);
      step.no = cleanText(src.no, 32);
      step.next = '';
    } else if (type === 'goto') {
      step.next = next;
      if (!step.next) return fail('Шаг «' + id + '»: выберите шаг для перехода.');
    } else {
      step.next = '';
    }
    steps.push(step);
  }

  let startStepId = cleanText(input.startStepId, 32);
  if (!startStepId) {
    const startStep = steps.find((step) => step.type === 'start') || steps[0];
    startStepId = startStep ? startStep.id : '';
  }
  if (startStepId && !ids.has(startStepId)) return fail('Стартовый шаг не найден.');
  if (enabled && !startStepId) return fail('Добавьте стартовый шаг.');

  const checkRef = (value, label) => {
    if (value && !ids.has(value)) return fail('Шаг «' + value + '» не найден (' + label + ').');
    return null;
  };
  for (const step of steps) {
    for (const [key, label] of [['next', 'следующий шаг'], ['yes', 'ветка «Да»'], ['no', 'ветка «Нет»']]) {
      if (!step[key]) continue;
      const err = checkRef(step[key], label + ' шага «' + step.id + '»');
      if (err) return err;
    }
    if (Array.isArray(step.buttons)) {
      for (const button of step.buttons) {
        if (!button.next) continue;
        const err = checkRef(button.next, 'кнопка «' + button.text + '» шага «' + step.id + '»');
        if (err) return err;
      }
    }
  }
  return { ok: true, scenario: { enabled, startStepId, steps } };
}

function evalCondition(step, vars) {
  const value = String((vars && vars[step.variable]) || '');
  const expected = String(step.value || '');
  switch (step.operator) {
    case 'equals': return value.trim().toLowerCase() === expected.trim().toLowerCase();
    case 'not_equals': return value.trim().toLowerCase() !== expected.trim().toLowerCase();
    case 'contains': return value.toLowerCase().includes(expected.toLowerCase());
    case 'empty': return !value.trim();
    case 'not_empty': return !!value.trim();
    default: return false;
  }
}

function formatBotText(text, vars) {
  return String(text || '').replace(/\{\{\s*([a-zA-ZА-Яа-яЁё][a-zA-Z0-9А-Яа-яЁё_]{0,31})\s*\}\}/g, (_match, name) => {
    const value = vars && vars[name];
    return value == null ? '' : String(value);
  });
}

function defaultScenario(name) {
  const title = String(name || 'бот').trim() || 'бот';
  return {
    enabled: true,
    startStepId: 'start',
    steps: [
      { id: 'start', type: 'start', next: 'hello' },
      { id: 'hello', type: 'message', text: 'Привет! Я ' + title + '. Чем помочь?', buttons: [
        { text: 'Рассказать о боте', next: 'about' },
        { text: 'Связаться с создателем', next: 'contact' }
      ], next: '' },
      { id: 'about', type: 'message', text: 'Это бот Modern messenger. Его сценарий можно изменить в конструкторе.', buttons: [], next: 'stop' },
      { id: 'contact', type: 'question', text: 'Напишите коротко, что вы хотите передать:', variable: 'message', next: 'thanks' },
      { id: 'thanks', type: 'message', text: 'Спасибо! Я сохранил ваш ответ и передал его создателю.', buttons: [], next: 'stop' },
      { id: 'stop', type: 'stop', next: '' }
    ]
  };
}

module.exports = { normalizeScenario, parseScenario, evalCondition, formatBotText, defaultScenario, STEP_TYPES, CONDITION_OPERATORS };
