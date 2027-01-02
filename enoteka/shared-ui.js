import { block } from './shell.js';
import { button, dialog, field, h, select, text } from './ui.js';
import { createWarehouse, invitedFolder, moveWarehouse, openWarehouse } from './shared.js';

export function sharedWarehouses(shell, store) {
  const { provider } = shell.sync;
  return block('Общие склады', provider.signedIn
    ? button('Открыть общие склады', () => showWarehouses(shell, store))
    : h('p', { class: 'hint' }, 'Чтобы работать с общими складами, войдите в Яндекс.'));
}

export function showWarehouses(shell, store, { initialFolder = "", initialSource = "" } = {}) {
  const { disk } = shell.sync.provider;
  let warehouse, pending, busy = false, message = '', invite = false, inviteStatus = '', inviteTextVisible = false;
  const bookmarksKey = 'shared.folders:' + (shell.sync.provider.login || '');
  let bookmarks = shell.db.get(bookmarksKey, {});
  let folder = initialFolder, name = '', position = '', source = initialSource, drink = '', qty = '1';
  let autoOpen = !!initialFolder;

  dialog({
    title: 'Общие склады',
    build(redraw) {
      const run = async (action, inviteAfterOpen = false) => {
        if (busy) return;
        busy = true;
        message = '';
        redraw();
        try {
          warehouse = await action();
          if (inviteAfterOpen) invite = true;
          folder = warehouse.folder;
          bookmarks = { ...bookmarks, [folder]: warehouse.name };
          await shell.db.set(bookmarksKey, bookmarks);
        } catch (e) {
          message = e.message || 'Не удалось открыть общий склад';
        } finally {
          busy = false;
          redraw();
        }
      };
      const status = busy ? h('p', { role: 'status' }, 'Обмен с Яндекс Диском…') : message && h('p', { role: 'status' }, message);
      const act = (label, handler, disabled = false) => button(label, handler, '', { disabled: busy || disabled });
      if (autoOpen) {
        autoOpen = false;
        queueMicrotask(() => run(() => openWarehouse(disk, initialFolder)));
      }
      const linked = Object.fromEntries(store.linkedWarehouses.map((l) => [l.sharedFolder, l.name]));
      const local = store.locations.filter((l) => !l.parentId);
      const convert = async () => {
        if (!await shell.sync.now()) throw new Error(shell.sync.error || 'Дождитесь синхронизации с Яндекс Диском');
        const result = await store.makeShared(source, (location, positions) => location.sharedFolder
          ? openWarehouse(disk, location.sharedFolder)
          : createWarehouse(disk, location.name, positions, 'Enoteka-' + location.id));
        if (!await shell.sync.now()) message = 'Склад подключён. Повторите личную синхронизацию перед приглашением участников.';
        return result;
      };
      if (!warehouse) {
        const join = act('Подключить склад', () => run(() => openWarehouse(disk, invitedFolder(folder))), !invitedFolder(folder));
        return [
          status,
          Object.entries({ ...bookmarks, ...linked }).map(([saved, label]) => act(label, () => run(() => openWarehouse(disk, saved)))),
          h('h3', null, 'Подключиться к складу'),
          h('p', null, 'Примите приглашение на Яндекс Диске и вставьте код, который прислал владелец.'),
          field('Код склада или сообщение владельца', text(folder, (v) => {
            folder = v;
            join.disabled = busy || !invitedFolder(folder);
          }, { disabled: busy })),
          join,
          field('Название нового склада', text(name, (v) => { name = v; }, { disabled: busy })),
          act('Создать общий склад', () => name.trim() && run(() => createWarehouse(disk, name.trim()), true)),
          local.length > 0 && field('Открыть доступ к существующему складу',
            select([['', 'Выберите склад'], ...local.map((l) => [l.id, l.name])], source, (v) => { source = v; redraw(); }, { disabled: busy }),
            'После подключения все участники, включая владельца, проводят движения в одном складе. Прежние записи останутся в личной базе как архив.'),
          local.length > 0 && act('Сделать склад общим', () => run(convert, true), !source),
        ];
      }

      const submit = (writeOff) => {
        if (!pending) {
          const count = Number(qty);
          if (!Number.isInteger(count) || count < 1 || count > 2147483647 || (!position && !drink.trim()) || (writeOff && !position)) {
            message = 'Укажите напиток и целое количество больше нуля';
            redraw();
            return;
          }
          const id = crypto.randomUUID();
          pending = { id, position: position || id, name: position ? '' : drink.trim(), delta: writeOff ? -count : count };
        }
        return run(async () => {
          const result = await moveWarehouse(disk, warehouse.folder, pending);
          if (result.history.some((entry) => entry.movement.id === pending.id)) {
            pending = null;
            drink = '';
            qty = '1';
          } else message = 'Яндекс ещё обрабатывает операцию. Повторите проверку.';
          return result;
        });
      };
      const code = warehouse.folder;
      const instructions = `Подключитесь к складу «${warehouse.name}» в «Домашней энотеке». Примите приглашение на Яндекс Диске, войдите в «Энотеку» с тем же аккаунтом и вставьте этот код в разделе «Общие склады»:\n${code}`;
      const share = async () => {
        try {
          if (navigator.share) await navigator.share({ text: instructions });
          else {
            await navigator.clipboard.writeText(instructions);
            inviteStatus = 'Инструкция скопирована';
          }
        } catch (e) {
          if (e.name === 'AbortError') return;
          inviteTextVisible = true;
        }
        redraw();
      };
      const inviteActions = invite && block('Доступ к складу',
        h('h3', null, '1. Выдайте доступ на Яндекс Диске'),
        h('p', null, 'Выберите папку склада → «Настроить доступ». Введите почту участника, выберите «Редактирование» и нажмите «Пригласить».'),
        h('code', null, code),
        h('div', { class: 'btns' },
          h('a', { class: 'btn', href: `https://disk.yandex.ru/client/disk/${encodeURIComponent(code)}`, target: '_blank', rel: 'noopener noreferrer' }, 'Открыть папку на Яндекс Диске'),
          act('Скопировать код склада', async () => {
            try {
              await navigator.clipboard.writeText(code);
              inviteStatus = 'Код склада скопирован';
            } catch {
              inviteTextVisible = true;
            }
            redraw();
          })),
        h('h3', null, '2. Передайте код для «Энотеки»'),
        h('p', null, 'Отправьте инструкцию. После принятия приглашения участник сможет подключиться по коду.'),
        act(navigator.share ? 'Отправить инструкцию' : 'Скопировать инструкцию', share),
        inviteStatus && h('p', { role: 'status' }, inviteStatus),
        inviteTextVisible && field('Инструкция для участника', h('textarea', { value: instructions, readOnly: true, rows: 3 })),
      );
      const names = new Map(warehouse.positions.map((p) => [p.id, p.name]));
      return [
        status, h('h3', null, warehouse.name),
        act(invite ? 'Скрыть шаги приглашения' : 'Пригласить участника', () => { invite = !invite; redraw(); }),
        inviteActions,
        h('div', { class: 'btns' },
          act('Обновить', () => run(() => openWarehouse(disk, warehouse.folder))),
          act('Другой склад', () => { warehouse = null; position = ''; pending = null; invite = false; inviteStatus = ''; inviteTextVisible = false; redraw(); })),
        field('Напиток', select([['', 'Новая позиция'], ...warehouse.positions.map((p) => [p.id, `${p.name} · ${p.qty}`])], position,
          (v) => { position = v; redraw(); }, { disabled: busy || !!pending })),
        !position && field('Название напитка', text(drink, (v) => { drink = v; }, { disabled: busy || !!pending })),
        field('Количество', text(qty, (v) => { qty = v; }, { inputMode: 'numeric', disabled: busy || !!pending })),
        h('div', { class: 'btns' }, pending
          ? [act('Проверить операцию', () => submit(false)), act('Закрыть операцию', () => { pending = null; redraw(); })]
          : [act('Поступление', () => submit(false)), position && act('Списание', () => submit(true))]),
        h('h3', null, 'Движения'),
        warehouse.history.map(({ movement, applied, at }) => h('p', null,
          `${new Date(at).toLocaleString('ru')} · ${names.get(movement.position) || movement.name} · ${movement.delta > 0 ? '+' : ''}${movement.delta}${applied ? '' : ' · Отклонено'}`)),
      ];
    },
    actions: (close) => [button('Закрыть', close)],
  });
}
