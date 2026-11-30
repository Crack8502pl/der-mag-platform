// src/components/contracts/wizard/utils/validation.ts
// Validation utilities for contract wizard

import type { SubsystemType } from '../../../../config/subsystemWizardConfig';
import { SUBSYSTEM_WIZARD_CONFIG } from '../../../../config/subsystemWizardConfig';
import type { SubsystemWizardData } from '../types/wizard.types';

export const OPTIONAL_KILOMETRAZ_HELP = 'Pole opcjonalne - np. 123,456 lub -0,305';

/**
 * Format Linia Kolejowa to normalized format (e.g., "lk-221" → "LK-221")
 * Accepts formats like: lk-221, LK 221, LK221, lk221, e-20, E 20, E20
 * Always returns format: XX-XXX (uppercase letters, dash, numbers)
 */
export const formatLiniaKolejowa = (value: string): string => {
  if (!value) return '';
  
  // Remove all spaces and dashes
  const cleaned = value.replace(/[\s-]/g, '').toUpperCase();
  
  // Split letters from numbers
  const match = cleaned.match(/^([A-Z]{1,2})(\d{1,4})$/);
  if (!match) return value.toUpperCase();
  
  const [, letters, numbers] = match;
  return `${letters}-${numbers}`; // Always format: XX-XXX
};

/**
 * Validate contract number format (R0000001_A)
 */
export const validateContractNumber = (value: string): boolean => {
  if (!value) return true; // Empty is valid (optional field)
  const regex = /^R\d{7}_[A-Z]$/;
  return regex.test(value);
};

/** Normalize kilometraż to decimal kilometres, preserving negative values. */
export const formatKilometrazDisplay = (value: string): string => {
  if (!value) return '';
  return cleanKilometrazInput(value);
};

/**
 * Keep valid kilometraż digits, a leading minus sign and up to three decimals.
 */
export const cleanKilometrazInput = (value: string): string => {
  const trimmed = value.trimStart();
  const negative = trimmed.startsWith('-');
  const cleaned = trimmed.replace(/[^\d,.+]/g, '');
  const separatorIndex = cleaned.search(/[,.+]/);
  const integerPart = (separatorIndex === -1 ? cleaned : cleaned.slice(0, separatorIndex)).slice(0, 5);
  const fractionPart = separatorIndex === -1
    ? ''
    : cleaned.slice(separatorIndex + 1).replace(/[,.+]/g, '').slice(0, 3);
  const hasSeparator = separatorIndex !== -1;

  return `${negative ? '-' : ''}${integerPart}${hasSeparator ? `,${fractionPart}` : ''}`;
};

/**
 * Validate uniqueness of IP pools across subsystems
 */
export const validateUniqueIPPools = (subsystems: SubsystemWizardData[]): { valid: boolean; error?: string } => {
  console.log('🔍 Validating IP pools for subsystems:', subsystems.length);
  
  // Get all IP pools from subsystems (skip empty/undefined)
  const ipPools = subsystems
    .map((s, index) => ({ 
      ipPool: s.ipPool?.trim(), 
      type: s.type,
      index 
    }))
    .filter(s => s.ipPool); // Only subsystems with assigned pool
  
  console.log('🔍 IP pools to validate:', ipPools);
  
  // If no subsystem has a pool - validation passes
  if (ipPools.length === 0) {
    console.log('✅ No IP pools assigned, validation passes');
    return { valid: true };
  }
  
  // Look for duplicates
  const seen = new Map<string, { type: SubsystemType; index: number }>();
  const duplicates: string[] = [];
  
  for (const pool of ipPools) {
    if (seen.has(pool.ipPool!)) {
      const existing = seen.get(pool.ipPool!)!;
      const config1 = SUBSYSTEM_WIZARD_CONFIG[existing.type];
      const config2 = SUBSYSTEM_WIZARD_CONFIG[pool.type];
      duplicates.push(
        `${config1.label} i ${config2.label} mają tę samą pulę IP: ${pool.ipPool}`
      );
    } else {
      seen.set(pool.ipPool!, { type: pool.type, index: pool.index });
    }
  }
  
  if (duplicates.length > 0) {
    console.log('❌ IP pool validation failed:', duplicates);
    return {
      valid: false,
      error: `Podsystemy w kontrakcie muszą mieć różne pule adresowe IP!\n${duplicates.join('\n')}`
    };
  }
  
  console.log('✅ IP pool validation passed');
  return { valid: true };
};
