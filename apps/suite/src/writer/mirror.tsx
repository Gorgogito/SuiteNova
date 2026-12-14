// «Nueva ventana»: una segunda ventana que muestra el mismo documento y lo sigue mientras se edita en la primera.
// Es de consulta: para escribir, la ventana original.
import { t } from '@suitenova/core-ui';
import { useEffect, useState } from 'react';
import './messages-views';

export const mirrorChannel = (id: string): string => `suitenova.writer.mirror.${id}`;

export type MirrorMessage = { type: 'hello' } | { type: 'page'; html: string; title: string } | { type: 'closed' };

export function MirrorView({ id }: { id: string }) {
  const [page, setPage] = useState<{ html: string; title: string } | null>(null);
  const [gone, setGone] = useState(false);
  useEffect(() => {
    const channel = new BroadcastChannel(mirrorChannel(id));
    channel.onmessage = (e: MessageEvent<MirrorMessage>) => {
      if (e.data.type === 'page') {
        setPage(e.data);
        setGone(false);
        document.title = e.data.title;
      } else if (e.data.type === 'closed') setGone(true);
    };
    channel.postMessage({ type: 'hello' } satisfies MirrorMessage);
    return () => channel.close();
  }, [id]);
  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100vh' }}>
      <div role="status" style={{ padding: '6px 12px', borderBottom: '1px solid #ccc', fontFamily: 'Segoe UI, sans-serif', fontSize: 13 }}>
        {gone ? t('La ventana del documento se cerró: esto es lo último que mostraba.') : t('Ventana de consulta: sigue los cambios de la ventana donde se edita.')}
      </div>
      {page ? <iframe title={page.title} srcDoc={page.html} sandbox="allow-same-origin" style={{ flex: 1, border: 0 }} /> : <p style={{ padding: 12, fontFamily: 'Segoe UI, sans-serif' }}>{t('Esperando el documento…')}</p>}
    </div>
  );
}
