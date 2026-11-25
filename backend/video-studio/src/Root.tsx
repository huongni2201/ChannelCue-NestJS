import { Composition } from 'remotion';
import { Reup, totalFrames, type Props } from './Reup';
import props from '../props.json';

const DIMENSIONS = {
  '9:16': { width: 720, height: 1280 },
  '1:1': { width: 1080, height: 1080 },
  '16:9': { width: 1280, height: 720 },
} as const;

export const Root = () => (
  <Composition id="Reup" component={Reup} fps={30} width={720} height={1280}
    defaultProps={props as Props}
    calculateMetadata={({ props }) => {
      const dims = DIMENSIONS[props.dinhDang || '9:16'] || DIMENSIONS['9:16'];
      return { durationInFrames: Math.max(30, totalFrames(props)), width: dims.width, height: dims.height };
    }} />
);
