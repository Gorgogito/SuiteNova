// «Mostrar marcas > Revisores»: de quién se ven los cambios y los comentarios.
import { Button, Menu, MenuItemCheckbox, MenuItem, MenuList, MenuPopover, MenuTrigger } from '@fluentui/react-components';
import { Icon, t } from '@suitenova/core-ui';
import { useState } from 'react';
import type { WriterUI } from './commands';
import './messages-review';
import { listChanges } from './review';

export function ReviewersMenu({ ui }: { ui: WriterUI }) {
  const c = ui.ctl;
  const [open, setOpen] = useState(false);
  const authors = open && c.mainView ? [...new Set([...listChanges(c.body).map((x) => x.author), ...c.comments.map((x) => x.author)])].sort((a, b) => a.localeCompare(b)) : [];
  const shown = authors.filter((a) => !c.hiddenReviewers.has(a));
  return (
    <Menu
      open={open}
      onOpenChange={(_e, d) => setOpen(d.open)}
      checkedValues={{ reviewer: shown }}
      onCheckedValueChange={(_e, d) => {
        c.hiddenReviewers = new Set(authors.filter((a) => !d.checkedItems.includes(a)));
        c.touch();
      }}
    >
      <MenuTrigger disableButtonEnhancement>
        <Button appearance="subtle" size="small" icon={<Icon name="user" />} aria-label={t('Qué revisores se muestran')}>
          {t('Revisores')}
        </Button>
      </MenuTrigger>
      <MenuPopover>
        <MenuList>
          {authors.length === 0 && <MenuItem disabled>{t('No hay marcas de revisores')}</MenuItem>}
          {authors.map((a) => (
            <MenuItemCheckbox key={a} name="reviewer" value={a}>
              {a}
            </MenuItemCheckbox>
          ))}
        </MenuList>
      </MenuPopover>
    </Menu>
  );
}
