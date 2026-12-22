export interface Forecast {
  method: string;
  nextBandwidthPercent: number;
  reason?: string;
  predictions?: { timestamp: string; lstm: number; gru: number; persistence: number }[];
}

export default function TrafficForecast({ forecast }: { forecast: Forecast }) {
  return <div className="overflow-x-auto">
    {!forecast.predictions ? <>
      <p>Next bandwidth estimate · {forecast.nextBandwidthPercent.toFixed(1)}% (last-reading baseline)</p>
      {forecast.reason && <p className="text-slate-400">{forecast.reason}</p>}
    </> : <table className="w-full text-left text-sm">
      <caption className="mb-2 text-left font-medium">Bandwidth utilization forecast</caption>
      <thead><tr className="text-slate-400">
        <th scope="col" className="pr-3">Minute ahead</th>
        <th scope="col" className="pr-3">LSTM</th>
        <th scope="col" className="pr-3">GRU</th>
        <th scope="col">Last reading</th>
      </tr></thead>
      <tbody>{forecast.predictions.map((point, index) => <tr key={point.timestamp} className="border-t border-slate-800">
        <th scope="row" className="py-1 font-normal">+{index + 1}</th>
        <td>{point.lstm.toFixed(1)}%</td><td>{point.gru.toFixed(1)}%</td><td>{point.persistence.toFixed(1)}%</td>
      </tr>)}</tbody>
    </table>}
  </div>;
}
