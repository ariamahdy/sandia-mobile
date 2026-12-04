import { driver } from '@wdio/globals';
import { loadEnv, uatSource } from '@config';
import { rootHooks } from './lifecycle';

const currentTarget = () => {
  const env = loadEnv(driver.isAndroid ? 'android' : 'ios', uatSource(process.env, process.cwd()));
  return { appId: env.appId, clearData: driver.isAndroid && env.clearDataEachTest };
};

export const mochaHooks = rootHooks(currentTarget);
