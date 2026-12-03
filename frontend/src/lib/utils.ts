import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import { Paper } from './types';
import { formatBibTeX } from './citations';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatNumber(num: number | null | undefined): string {
  if (num === null || num === undefined) return 'Not reported';
  if (num >= 1_000_000) return (num / 1_000_000).toFixed(1) + 'M';
  if (num >= 1_000) return (num / 1_000).toFixed(1) + 'k';
  return num.toString();
}

export function generateBibTeX(paper: Paper): string {
  return formatBibTeX(paper);
}
