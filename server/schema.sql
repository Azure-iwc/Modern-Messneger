-- Modern messenger: схема базы данных (PostgreSQL). Повторный запуск безопасен.

create table if not exists users (
  id bigint generated always as identity primary key,
  username text not null,
  username_lc text not null unique,
  display_name text not null,
  password_hash text not null,
  color text not null default '#1BA1E2',
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);

-- Загруженные аватарки (JPG/PNG/WebP до 512 КБ). Хранятся в базе, раздаются по /api/avatars/:id
create table if not exists avatars (
  id bigint generated always as identity primary key,
  mime text not null,
  data bytea not null,
  size integer not null,
  created_at timestamptz not null default now()
);

alter table users add column if not exists avatar_id bigint references avatars(id) on delete set null;

create table if not exists sessions (
  token_hash text primary key,
  user_id bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index if not exists sessions_user_idx on sessions(user_id);
create index if not exists sessions_expires_idx on sessions(expires_at);

create table if not exists chats (
  id bigint generated always as identity primary key,
  kind text not null check (kind in ('direct', 'group')),
  title text,
  dm_key text unique,
  created_by bigint references users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists chat_members (
  chat_id bigint not null references chats(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_message_id bigint not null default 0,
  primary key (chat_id, user_id)
);
create index if not exists chat_members_user_idx on chat_members(user_id);

create table if not exists messages (
  id bigint generated always as identity primary key,
  chat_id bigint not null references chats(id) on delete cascade,
  sender_id bigint not null references users(id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists messages_chat_id_idx on messages(chat_id, id);

-- Каналы: публикует только владелец, подписчики читают
create table if not exists channels (
  id bigint generated always as identity primary key,
  title text not null,
  description text not null default '',
  color text not null,
  avatar_id bigint references avatars(id) on delete set null,
  owner_id bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists channel_subscribers (
  channel_id bigint not null references channels(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_read_message_id bigint not null default 0,
  primary key (channel_id, user_id)
);
create index if not exists channel_subscribers_user_idx on channel_subscribers(user_id);

create table if not exists channel_messages (
  id bigint generated always as identity primary key,
  channel_id bigint not null references channels(id) on delete cascade,
  sender_id bigint not null references users(id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists channel_messages_channel_idx on channel_messages(channel_id, id);

-- Сообщества: объединяют несколько групповых чатов; владелец добавляет участников и создаёт чаты
create table if not exists communities (
  id bigint generated always as identity primary key,
  title text not null,
  description text not null default '',
  color text not null,
  avatar_id bigint references avatars(id) on delete set null,
  owner_id bigint not null references users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists community_members (
  community_id bigint not null references communities(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (community_id, user_id)
);
create index if not exists community_members_user_idx on community_members(user_id);

alter table chats add column if not exists avatar_id bigint references avatars(id) on delete set null;
alter table chats add column if not exists community_id bigint references communities(id) on delete set null;
create index if not exists chats_community_idx on chats(community_id);

-- Администраторы приложения и блокировка пользователей
alter table users add column if not exists is_admin boolean not null default false;
alter table users add column if not exists banned_at timestamptz;
-- Логин #azure — владелец и администратор мессенджера с самого начала
update users set is_admin = true where username_lc = 'azure';

-- Серверы (как в Discord): участники, текстовые каналы и сообщения
create table if not exists servers (
  id bigint generated always as identity primary key,
  title text not null,
  description text not null default '',
  color text not null,
  owner_id bigint not null references users(id) on delete cascade,
  invite_code text not null unique,
  created_at timestamptz not null default now()
);

create table if not exists server_members (
  server_id bigint not null references servers(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'admin', 'member')),
  joined_at timestamptz not null default now(),
  primary key (server_id, user_id)
);
create index if not exists server_members_user_idx on server_members(user_id);

create table if not exists server_channels (
  id bigint generated always as identity primary key,
  server_id bigint not null references servers(id) on delete cascade,
  title text not null,
  description text not null default '',
  position integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists server_channels_server_idx on server_channels(server_id);

create table if not exists server_messages (
  id bigint generated always as identity primary key,
  channel_id bigint not null references server_channels(id) on delete cascade,
  sender_id bigint not null references users(id) on delete cascade,
  text text not null,
  created_at timestamptz not null default now()
);
create index if not exists server_messages_channel_idx on server_messages(channel_id, id);

create table if not exists server_reads (
  channel_id bigint not null references server_channels(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  last_read_message_id bigint not null default 0,
  primary key (channel_id, user_id)
);

-- Тег сервера (короткая метка рядом с именем аккаунта) и выбранный тег в профиле пользователя
alter table servers add column if not exists tag text;
alter table users add column if not exists tag_server_id bigint references servers(id) on delete set null;
alter table users add column if not exists tag_enabled boolean not null default true;

-- Приватность: скрыть себя из вкладки «Люди» (другие не видят в списке пользователей).
alter table users add column if not exists hidden_from_people boolean not null default false;

-- Вложения сообщений: на сервере хранятся только метаданные (id, вид, имя, размер, тип).
-- Сами файлы, фото, видео и стикеры лежат локально у отправителя и передаются получателю напрямую (P2P).
alter table messages add column if not exists attachment text;
alter table channel_messages add column if not exists attachment text;
alter table server_messages add column if not exists attachment text;

-- FCM-токены устройств для push-уведомлений (Android). Сам токен — идентификатор доставки, не секрет пользователя.
create table if not exists push_tokens (
  token text primary key,
  user_id bigint not null references users(id) on delete cascade,
  platform text not null default 'android',
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_idx on push_tokens(user_id);

-- Облачные вложения (тестовый режим TeraBox-совместимого хранилища): байты файлов, фото и видео
-- лежат на сервере в таблице ниже, а в сообщении хранится ссылка cloudId.
create table if not exists cloud_files (
  id bigint generated always as identity primary key,
  owner_id bigint not null references users(id) on delete cascade,
  storage text not null default 'test',
  remote_key text,
  name text not null,
  mime text not null default 'application/octet-stream',
  kind text not null default 'file',
  size integer not null,
  sha256 text not null,
  data bytea,
  created_at timestamptz not null default now()
);
create index if not exists cloud_files_owner_idx on cloud_files(owner_id);
-- Боты мессенджера: бот — это пользователь с флагом is_bot и записью в bots.
alter table users add column if not exists is_bot boolean not null default false;

create table if not exists bots (
  id bigint generated always as identity primary key,
  user_id bigint not null unique references users(id) on delete cascade,
  owner_id bigint references users(id) on delete set null,
  username text not null unique,
  name text not null,
  description text not null default '',
  token_hash text not null unique,
  token_prefix text not null,
  builtin boolean not null default false,
  created_at timestamptz not null default now()
);

-- очередь обновлений для ботов (getUpdates): сообщения, написанные боту
create table if not exists bot_updates (
  id bigint generated always as identity primary key,
  bot_id bigint not null references bots(id) on delete cascade,
  payload text not null,
  created_at timestamptz not null default now()
);
create index if not exists bot_updates_bot_idx on bot_updates(bot_id, id);
-- TeraBox-бэкенд: идентификатор файла в облаке TeraBox (fs_id) для скачивания и удаления.
alter table cloud_files add column if not exists remote_id text;

-- Конструктор ботов (как в amo): сценарий хранится JSON-текстом в карточке бота,
-- кнопки под сообщениями бота — отдельным JSON-полем, состояние диалога — в bot_sessions.
alter table bots add column if not exists scenario text not null default '';
alter table messages add column if not exists buttons text;
create table if not exists bot_sessions (
  bot_id bigint not null references bots(id) on delete cascade,
  user_id bigint not null references users(id) on delete cascade,
  chat_id bigint not null references chats(id) on delete cascade,
  step_id text not null default '',
  vars text not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (bot_id, user_id, chat_id)
);
create index if not exists bot_sessions_bot_idx on bot_sessions(bot_id, updated_at);