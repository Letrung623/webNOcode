import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { CreateProjectBody, LastScreen, ProjectDto } from '../shared/contract';
import { api } from './api/client';
import { useShell } from './ui/shell';
import { t } from './strings';

const SUFFIX: Record<LastScreen, string> = { 'tao-giao-dien': 'tao', 'ban-lam-viec': 'ban-lam-viec', 'trien-khai': 'trien-khai' };

export const projectPath = (id: string, screen: LastScreen) => `/du-an/${id}/${SUFFIX[screen]}`;
export const NEW = 'moi';

/**
 * The project of a `/du-an/:id/<screen>` route. `moi` is a new unsaved context: nothing is created until
 * `ensure()` (UC-05/UC-18 lazy creation), which then replaces the URL without remounting the screen.
 */
export function useProject(screen: LastScreen, origin: CreateProjectBody['origin']) {
  const { id: routeId = NEW } = useParams();
  const navigate = useNavigate();
  const { toast } = useShell();
  const [project, setProject] = useState<ProjectDto | null>(null);
  const [loaded, setLoaded] = useState(routeId === NEW);
  const ref = useRef<ProjectDto | null>(null);
  ref.current = project;
  const createdHere = useRef<string | null>(null);
  const creating = useRef<Promise<ProjectDto> | null>(null);

  useEffect(() => {
    if (routeId === NEW) { setProject(null); setLoaded(true); return; }
    if (createdHere.current === routeId) return;
    let cancelled = false;
    setLoaded(false);
    api.project(routeId).then(async (p) => {
      if (cancelled) return;
      setProject(p);
      setLoaded(true);
      if (p.last_screen !== screen) {
        const patched = await api.patchProject(p.id, { last_screen: screen }).catch(() => null);
        if (patched && !cancelled) setProject(patched);
      }
    }).catch((e: Error) => {
      if (cancelled) return;
      toast(e.message);
      navigate('/bat-dau-tao', { replace: true });
    });
    return () => { cancelled = true; };
  }, [routeId, screen, navigate, toast]);

  const ensure = useCallback(async (name?: string): Promise<ProjectDto> => {
    if (ref.current) return ref.current;
    creating.current ??= (async () => {
      let p = await api.createProject(name ? { origin, name } : { origin });
      if (p.last_screen !== screen) p = await api.patchProject(p.id, { last_screen: screen }).catch(() => p);
      createdHere.current = p.id;
      ref.current = p;
      setProject(p);
      navigate(projectPath(p.id, screen), { replace: true });
      return p;
    })();
    try { return await creating.current; } finally { creating.current = null; }
  }, [origin, screen, navigate]);

  return { project, setProject, ensure, loaded, isNew: routeId === NEW };
}

export function relativeTime(iso: string, now = Date.now()): string {
  const d = new Date(iso);
  const min = Math.floor((now - d.getTime()) / 60000);
  if (min < 1) return t.thoiGian.vuaXong;
  if (min < 60) return t.thoiGian.phut(min);
  const startOfToday = new Date(now); startOfToday.setHours(0, 0, 0, 0);
  if (d.getTime() >= startOfToday.getTime()) return t.thoiGian.gio(Math.floor(min / 60));
  const days = Math.ceil((startOfToday.getTime() - d.getTime()) / 86400000);
  if (days <= 1) return t.thoiGian.homQua;
  if (days < 7) return t.thoiGian.ngay(days);
  return d.toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

/** "BH-01" → "bh01", the mockup's data-id suffix for frame cards and chips. */
export const codeSlug = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, '');
