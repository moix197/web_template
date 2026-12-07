import { slugify, parseDate, parseNumber } from '@moix197/helpers';
import type { TransformType } from './types';

/**
 * Transform an extracted value based on type
 * @param value - Raw extracted value
 * @param transform - Transform type to apply
 * @returns Transformed value
 */
export function transformValue(value: string, transform: TransformType): string | number | Date | null {
    if (!value) return null;

    switch (transform) {
        case 'trim':
            return value.trim();

        case 'parseDate':
            return parseDate(value);

        case 'parseNumber':
            return parseNumber(value);

        case 'uppercase':
            return value.toUpperCase();

        case 'lowercase':
            return value.toLowerCase();

        case 'slugify':
            return slugify(value);

        case 'none':
        default:
            return value;
    }
}
