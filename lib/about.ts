// lib/about.ts
// About Hifreety. Who we are and what we do. This is content the owners asked to keep OUT of the Terms.
// DRAFT wording from the owners' brief: confirm every line before launch. No figures live here.
import type { LegalInfo } from './legal';

export type AboutBlock = { h: string; p: string[] };

export function buildAbout(info: LegalInfo): { title: string; lead: string; blocks: AboutBlock[] } {
  const name = info.entity || 'Hifreety Empowerment Foundation';
  return {
    title: `About ${name}`,
    lead: `${name} is a non-governmental organisation (NGO).`,
    blocks: [
      { h: 'What we do', p: [
        `We invest in empowerment and in other businesses, such as travel and tours, among others.`,
        `The Hifreety app is one way people take part: members save a fixed weekly amount towards a plan whose payout is set before they begin.`,
      ] },
      { h: 'How the plans work', p: [
        `The amounts on each plan are fixed in advance by Hifreety. They do not go up or down with how any business performs. Taking part in a plan does not make you an owner of any business, land, produce or other asset.`,
        `At the end of some plans, Hifreety gives members a non-cash appreciation, called an Incentive. Incentives are collected in person.`,
      ] },
      { h: 'Who can take part', p: [`Anyone with a bank account in their own name can join.`] },
      { h: 'The rules', p: [`The rules for using the app are in our Terms & Conditions. How we handle your information is in our Privacy notice.`] },
    ],
  };
}
