import type { ReactNode } from 'react';
import { Box, Text } from 'ink';
import { type Hint, ORANGE, hints } from './Bars.tsx';

function Keys({ title, items }: { title: string; items: Hint[] }) {
  return (
    <Box flexDirection="column" marginBottom={1}>
      <Text bold color="cyanBright">{title}</Text>
      {items.map(([keys, what]) => (
        <Field key={keys} label={keys} width={20}>{what}</Field>
      ))}
    </Box>
  );
}

export function Help({ height, workload }: { height: number; workload: boolean }) {
  const full = hints('full', workload).slice(0, 5);
  return (
    <Box flexDirection="column" height={height} borderStyle="round" borderColor="cyanBright" paddingX={1} overflow="hidden">
      <Box gap={4}>
        <Keys title="Keys" items={hints('grid', workload)} />
        <Box flexDirection="column">
          <Keys title="In fullscreen" items={full} />
          <Text bold color="cyanBright">Good to know</Text>
          <Text>• The menu bar lists every panel; its key opens it, focuses it if it is open, and closes it if it is focused.</Text>
          <Text>• i opens the info panel: pod and workload details, and what each issue means.</Text>
          <Text>• x closes the focused panel (the Ｘ button in its title).</Text>
          <Text>
            • r (<Text color={ORANGE}>r restart pod</Text> in the header) restarts the pod of the focused panel, and only that pod: after you
            confirm, it is deleted and its controller starts a new one. Pods without a controller are not restarted.
          </Text>
          <Text>• D opens kdiag on the focused panel's pod: what it can reach on the network, and why not. unklog comes back when kdiag quits.</Text>
          <Text>• F opens file2pod on the focused panel's container: its files beside yours, to copy, view or edit. unklog comes back when file2pod quits.</Text>
          {workload && <Text>• R (<Text color={ORANGE}>R rollout</Text> in the header) restarts every pod of the workload gradually (rollout restart); S scales it to the number of replicas you type.</Text>}
          {workload && <Text>• Each pod has its own panels in the menu bar; open the ones you want side by side.</Text>}
          <Text>• Lines marked <Text color="red">▌</Text> triggered an issue rule; ] and [ jump between them.</Text>
          <Text>• Rules are YAML files; see the README to add your own.</Text>
          <Text>{'\n'}Press any key to close.</Text>
        </Box>
      </Box>
    </Box>
  );
}

function Field({ label, width = 9, children }: { label: string; width?: number; children: ReactNode }) {
  return (
    <Box>
      <Box width={width} flexShrink={0}>
        <Text bold color="yellowBright">{label}</Text>
      </Box>
      <Text>{children}</Text>
    </Box>
  );
}
