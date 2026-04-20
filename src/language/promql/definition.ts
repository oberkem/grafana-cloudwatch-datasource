import { LanguageDefinition } from '../monarch/register';

const promqlLanguageDefinition: LanguageDefinition = {
  id: 'cloudwatch-promql',
  extensions: ['.promql'],
  aliases: ['PromQL', 'promql'],
  mimetypes: [],
  loader: () => import('./language'),
};

export default promqlLanguageDefinition;
