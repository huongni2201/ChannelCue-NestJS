import { Composition } from 'remotion';
import { Reup, totalFrames, type Props } from './Reup';
import props from '../props.json';

export const Root = () => (
  <Composition id="Reup" component={Reup} fps={30} width={720} height={1280}
    defaultProps={props as Props}
    calculateMetadata={({ props }) => ({ durationInFrames: totalFrames(props) })} />
);
